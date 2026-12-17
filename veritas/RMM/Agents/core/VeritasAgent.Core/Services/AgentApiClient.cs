using System.IO.Compression;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Logging;
using VeritasAgent.Models;

namespace VeritasAgent.Services;

public sealed class AgentApiClient : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>Bodies above this size are gzip-compressed (full inventories are mostly repetitive JSON).</summary>
    private const int GzipThresholdBytes = 8 * 1024;

    private readonly HttpClient _http;
    private readonly HttpClient _downloadHttp;
    private readonly ILogger<AgentApiClient> _logger;

    public AgentApiClient(ILogger<AgentApiClient> logger)
    {
        _logger = logger;
        _http = CreateClient(TimeSpan.FromSeconds(90));
        // Packages can be ~70 MB on a slow branch-office link.
        _downloadHttp = CreateClient(TimeSpan.FromMinutes(20));
    }

    private static HttpClient CreateClient(TimeSpan timeout)
    {
        var handler = new SocketsHttpHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
            PooledConnectionLifetime = TimeSpan.FromMinutes(10),
            ConnectTimeout = TimeSpan.FromSeconds(20)
        };
        var http = new HttpClient(handler) { Timeout = timeout };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"VeritasAgent/{AgentInfo.Version} ({AgentInfo.Platform}; {AgentInfo.Arch})");
        http.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return http;
    }

    public static string NormalizeApiBase(string apiUrl)
    {
        var baseUrl = (apiUrl ?? "").Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(baseUrl))
            throw new InvalidOperationException("Missing API URL");
        if (!baseUrl.EndsWith("/api", StringComparison.OrdinalIgnoreCase))
            baseUrl += "/api";
        return baseUrl;
    }

    public async Task<EnrollPreviewResponse> PreviewEnrollmentAsync(string apiUrl, string enrollmentToken, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/enroll/preview";
        using var response = await SendWithRetryAsync(() => new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(new { enrollmentToken }, options: JsonOptions)
        }, ct);

        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);

        return await response.Content.ReadFromJsonAsync<EnrollPreviewResponse>(JsonOptions, ct)
               ?? throw new InvalidOperationException("Empty preview response");
    }

    /// <summary>One-shot preview for setup UIs (no DI).</summary>
    public static async Task<EnrollPreviewResponse> PreviewEnrollmentStaticAsync(
        string apiUrl, string enrollmentToken, CancellationToken ct = default)
    {
        using var http = CreateClient(TimeSpan.FromSeconds(20));
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/enroll/preview";
        using var response = await http.PostAsJsonAsync(url, new { enrollmentToken }, JsonOptions, ct);
        if (!response.IsSuccessStatusCode)
        {
            var err = await ReadError(response);
            throw new InvalidOperationException($"HTTP {(int)response.StatusCode}: {err}");
        }
        return await response.Content.ReadFromJsonAsync<EnrollPreviewResponse>(JsonOptions, ct)
               ?? throw new InvalidOperationException("Empty preview response");
    }

    public async Task<EnrollResponse> EnrollAsync(string apiUrl, EnrollRequest request, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/enroll";
        using var response = await SendWithRetryAsync(() => new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(request, options: JsonOptions)
        }, ct);

        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);

        var body = await response.Content.ReadFromJsonAsync<EnrollResponse>(JsonOptions, ct)
                   ?? throw new InvalidOperationException("Empty enroll response");
        if (string.IsNullOrWhiteSpace(body.AgentSecret))
            throw new InvalidOperationException("Enroll response missing agentSecret");
        return body;
    }

    public async Task<HeartbeatResponse> HeartbeatAsync(string apiUrl, string agentSecret, HeartbeatRequest request, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/heartbeat";
        var payload = JsonSerializer.SerializeToUtf8Bytes(request, JsonOptions);
        using var response = await SendWithRetryAsync(() =>
        {
            var msg = new HttpRequestMessage(HttpMethod.Post, url) { Content = CreateJsonBody(payload) };
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
            return msg;
        }, ct);

        await ThrowIfAuthOrBusy(response);
        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);

        return await response.Content.ReadFromJsonAsync<HeartbeatResponse>(JsonOptions, ct)
               ?? new HeartbeatResponse { Ok = true };
    }

    public async Task<AgentCommandsResponse> FetchCommandsAsync(string apiUrl, string agentSecret, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/commands";
        // A poll runs every ~20 s: never retry inline, the next poll is the retry.
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
        using var response = await _http.SendAsync(request, ct);

        await ThrowIfAuthOrBusy(response);
        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);

        return await response.Content.ReadFromJsonAsync<AgentCommandsResponse>(JsonOptions, ct)
               ?? new AgentCommandsResponse();
    }

    public async Task StartJobAsync(string apiUrl, string agentSecret, string jobId, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/jobs/{Uri.EscapeDataString(jobId)}/start";
        using var response = await SendWithRetryAsync(() =>
        {
            var msg = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(new { }, options: JsonOptions) };
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
            return msg;
        }, ct);
        await ThrowIfAuthOrBusy(response);
        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);
    }

    public async Task PostJobResultAsync(string apiUrl, string agentSecret, string jobId, JobResult result, CancellationToken ct)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/jobs/{Uri.EscapeDataString(jobId)}/result";
        var payload = JsonSerializer.SerializeToUtf8Bytes(result, JsonOptions);
        using var response = await SendWithRetryAsync(() =>
        {
            var msg = new HttpRequestMessage(HttpMethod.Post, url) { Content = CreateJsonBody(payload) };
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
            return msg;
        }, ct);
        await ThrowIfAuthOrBusy(response);
        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);
    }

    /// <summary>
    /// Tells the console where a running job stands (downloading 45 %, installing…).
    /// Best effort: one short attempt, never throws. Returns false when the server does not
    /// take progress (older server: 404) or no longer runs the job (409): stop sending then.
    /// </summary>
    public async Task<bool> ReportJobProgressAsync(string apiUrl, string agentSecret, string jobId, JobProgress progress, CancellationToken ct)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(10));
            var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/jobs/{Uri.EscapeDataString(jobId)}/progress";
            using var msg = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = JsonContent.Create(progress, options: JsonOptions)
            };
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
            using var response = await _http.SendAsync(msg, cts.Token);
            if (response.IsSuccessStatusCode) return true;
            _logger.LogDebug("Job progress not recorded ({Status})", (int)response.StatusCode);
            return (int)response.StatusCode is not (404 or 409);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger.LogDebug(ex, "Job progress not sent");
            return true;
        }
    }

    /// <summary>
    /// Tells the console where a self-update stands (downloading 40 %, installing…).
    /// Best effort: one short attempt, never throws — the update must not depend on it.
    /// </summary>
    public async Task ReportUpdateProgressAsync(
        string apiUrl, string agentSecret, string stage, int? percent, string targetVersion,
        string? message, CancellationToken ct)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(10));
            var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/update-progress";
            using var msg = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = JsonContent.Create(new { stage, percent, targetVersion, message }, options: JsonOptions)
            };
            msg.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
            using var response = await _http.SendAsync(msg, cts.Token);
            if (!response.IsSuccessStatusCode)
                _logger.LogDebug("Update progress not recorded ({Status})", (int)response.StatusCode);
        }
        catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
        {
            _logger.LogDebug(ex, "Update progress not sent");
        }
    }

    /// <summary>
    /// Downloads this platform's agent package and checks its SHA-256 against the value
    /// announced by the server (header and/or heartbeat). Throws on mismatch.
    /// <paramref name="progress"/> receives the downloaded percentage when the size is known.
    /// </summary>
    public async Task<string> DownloadPackageAsync(
        string apiUrl, string agentSecret, string packageFormat, string? expectedSha256,
        string destinationPath, CancellationToken ct, IProgress<int>? progress = null)
    {
        var url = $"{NormalizeApiBase(apiUrl)}/rmm/agent/update/{AgentInfo.Platform}/{AgentInfo.Arch}";
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", agentSecret);
        using var response = await _downloadHttp.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        await ThrowIfAuthOrBusy(response);
        if (!response.IsSuccessStatusCode)
            throw await ToApiException(response);

        var headerSha = response.Headers.TryGetValues("X-Veritas-Sha256", out var values) ? values.FirstOrDefault() : null;
        var expected = (expectedSha256 ?? headerSha)?.Trim().ToLowerInvariant();

        var tmp = destinationPath + ".part";
        string actual;
        await using (var input = await response.Content.ReadAsStreamAsync(ct))
        await using (var output = File.Create(tmp))
        using (var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
        {
            var buffer = new byte[81920];
            var total = response.Content.Headers.ContentLength;
            long received = 0;
            var lastPercent = -1;
            int read;
            while ((read = await input.ReadAsync(buffer, ct)) > 0)
            {
                sha.AppendData(buffer, 0, read);
                await output.WriteAsync(buffer.AsMemory(0, read), ct);
                received += read;
                if (progress is not null && total is > 0)
                {
                    var percent = (int)Math.Min(100, received * 100 / total.Value);
                    if (percent != lastPercent)
                    {
                        lastPercent = percent;
                        progress.Report(percent);
                    }
                }
            }
            actual = Convert.ToHexString(sha.GetHashAndReset()).ToLowerInvariant();
        }

        if (!string.IsNullOrEmpty(expected) && !string.Equals(expected, actual, StringComparison.Ordinal))
        {
            TryDelete(tmp);
            throw new InvalidOperationException($"Package checksum mismatch (expected {expected[..12]}…, got {actual[..12]}…)");
        }
        if (string.IsNullOrEmpty(expected))
            _logger.LogWarning("Server did not announce a package checksum — installing {Format} without verification", packageFormat);

        File.Move(tmp, destinationPath, overwrite: true);
        return destinationPath;
    }

    private static HttpContent CreateJsonBody(byte[] payload)
    {
        if (payload.Length < GzipThresholdBytes)
        {
            var plain = new ByteArrayContent(payload);
            plain.Headers.ContentType = new MediaTypeHeaderValue("application/json") { CharSet = "utf-8" };
            return plain;
        }

        using var buffer = new MemoryStream();
        using (var gzip = new GZipStream(buffer, CompressionLevel.Fastest, leaveOpen: true))
            gzip.Write(payload);
        var content = new ByteArrayContent(buffer.ToArray());
        content.Headers.ContentType = new MediaTypeHeaderValue("application/json") { CharSet = "utf-8" };
        content.Headers.ContentEncoding.Add("gzip");
        return content;
    }

    private async Task<HttpResponseMessage> SendWithRetryAsync(Func<HttpRequestMessage> factory, CancellationToken ct)
    {
        Exception? last = null;
        for (var attempt = 0; attempt < 3; attempt++)
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                using var request = factory();
                var response = await _http.SendAsync(request, ct);
                var status = (int)response.StatusCode;
                // 503/429 = server asks us to come back later: hand it to the caller, do not hammer.
                if (status >= 500 && status != 503 && attempt < 2)
                {
                    response.Dispose();
                    await DelayBackoff(attempt, ct);
                    continue;
                }
                return response;
            }
            catch (Exception ex) when ((ex is HttpRequestException || (ex is TaskCanceledException && !ct.IsCancellationRequested)) && attempt < 2)
            {
                last = ex;
                _logger.LogWarning("API request failed (attempt {Attempt}): {Message}", attempt + 1, ex.Message);
                await DelayBackoff(attempt, ct);
            }
        }
        throw last ?? new InvalidOperationException("API request failed");
    }

    private static async Task ThrowIfAuthOrBusy(HttpResponseMessage response)
    {
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            throw new AgentAuthException(await ReadError(response));
        if (response.StatusCode is HttpStatusCode.ServiceUnavailable or HttpStatusCode.TooManyRequests)
        {
            var retry = response.Headers.RetryAfter?.Delta
                        ?? (response.Headers.RetryAfter?.Date is { } date ? date - DateTimeOffset.UtcNow : (TimeSpan?)null)
                        ?? TimeSpan.FromSeconds(60);
            if (retry < TimeSpan.FromSeconds(5)) retry = TimeSpan.FromSeconds(5);
            if (retry > TimeSpan.FromMinutes(30)) retry = TimeSpan.FromMinutes(30);
            throw new ServerBusyException(retry, await ReadError(response));
        }
    }

    private static async Task DelayBackoff(int attempt, CancellationToken ct)
    {
        var jitter = Random.Shared.Next(250, 1500);
        var delay = TimeSpan.FromMilliseconds(Math.Pow(2, attempt) * 1000 + jitter);
        await Task.Delay(delay, ct);
    }

    private static async Task<Exception> ToApiException(HttpResponseMessage response)
    {
        var msg = await ReadError(response);
        return new InvalidOperationException($"HTTP {(int)response.StatusCode}: {msg}");
    }

    private static async Task<string> ReadError(HttpResponseMessage response)
    {
        try
        {
            var text = await response.Content.ReadAsStringAsync();
            if (string.IsNullOrWhiteSpace(text)) return response.ReasonPhrase ?? "error";
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.TryGetProperty("error", out var err))
                return err.GetString() ?? text;
            return text;
        }
        catch
        {
            return response.ReasonPhrase ?? "error";
        }
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { /* ignore */ }
    }

    public void Dispose()
    {
        _http.Dispose();
        _downloadHttp.Dispose();
    }
}

public sealed class AgentAuthException : Exception
{
    public AgentAuthException(string message) : base(message) { }
}

/// <summary>Server answered 503/429: come back after <see cref="RetryAfter"/>.</summary>
public sealed class ServerBusyException : Exception
{
    public ServerBusyException(TimeSpan retryAfter, string message) : base(message)
    {
        RetryAfter = retryAfter;
    }

    public TimeSpan RetryAfter { get; }
}
