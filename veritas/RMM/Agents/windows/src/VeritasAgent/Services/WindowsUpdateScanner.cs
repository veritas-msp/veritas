using System.Runtime.InteropServices;
using System.Text.RegularExpressions;

namespace VeritasAgent.Services;

/// <summary>
/// Pending Windows updates through the Windows Update Agent COM API (same source as the
/// Settings app / WSUS / Windows Update for Business). Runs on an STA thread with a hard timeout:
/// a stuck WU service must never block the inventory.
/// </summary>
internal static partial class WindowsUpdateScanner
{
    internal sealed class ScanResult
    {
        public List<Dictionary<string, object?>> Software { get; } = new();
        public List<Dictionary<string, object?>> Drivers { get; } = new();
    }

    public static ScanResult? Scan(TimeSpan timeout)
    {
        ScanResult? result = null;
        var thread = new Thread(() =>
        {
            try
            {
                result = ScanCore();
            }
            catch
            {
                result = null;
            }
        })
        {
            IsBackground = true,
            Name = "VeritasWuaScan"
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        return thread.Join(timeout) ? result : null;
    }

    private static ScanResult? ScanCore()
    {
        var sessionType = Type.GetTypeFromProgID("Microsoft.Update.Session");
        if (sessionType is null) return null;

        dynamic? session = null;
        try
        {
            session = Activator.CreateInstance(sessionType);
            if (session is null) return null;
            session.ClientApplicationID = "Veritas Agent";
            dynamic searcher = session.CreateUpdateSearcher();
            // Offline-capable: uses the configured source (WU, WSUS, WUfB).
            dynamic search = searcher.Search("IsInstalled=0 and IsHidden=0");
            dynamic updates = search.Updates;
            var result = new ScanResult();
            int count = updates.Count;
            for (var i = 0; i < count && i < 200; i++)
            {
                dynamic update = updates.Item(i);
                string title = update.Title ?? "";
                int type = update.Type; // 1 = software, 2 = driver
                string? severity = null;
                try { severity = update.MsrcSeverity; } catch { /* not always present */ }

                var kbs = new List<string>();
                try
                {
                    dynamic ids = update.KBArticleIDs;
                    int n = ids.Count;
                    for (var k = 0; k < n; k++) kbs.Add("KB" + (string)ids.Item(k));
                }
                catch { /* ignore */ }
                if (kbs.Count == 0)
                {
                    var match = KbRegex().Match(title);
                    if (match.Success) kbs.Add(match.Value.ToUpperInvariant());
                }

                var categories = new List<string>();
                try
                {
                    dynamic cats = update.Categories;
                    int n = cats.Count;
                    for (var c = 0; c < n; c++) categories.Add((string)cats.Item(c).Name);
                }
                catch { /* ignore */ }

                bool rebootLikely = false;
                try { rebootLikely = update.InstallationBehavior.RebootBehavior != 0; } catch { /* ignore */ }

                var item = new Dictionary<string, object?>
                {
                    ["title"] = title,
                    ["kb"] = kbs.FirstOrDefault(),
                    ["severity"] = string.IsNullOrWhiteSpace(severity) ? null : severity,
                    ["category"] = categories.FirstOrDefault(),
                    ["categories"] = categories,
                    ["rebootLikely"] = rebootLikely
                };
                if (type == 2) result.Drivers.Add(item);
                else result.Software.Add(item);
            }
            return result;
        }
        finally
        {
            if (session is not null && Marshal.IsComObject(session))
            {
                try { Marshal.FinalReleaseComObject(session); } catch { /* ignore */ }
            }
        }
    }

    [GeneratedRegex(@"KB\d{6,8}", RegexOptions.IgnoreCase)]
    private static partial Regex KbRegex();
}
