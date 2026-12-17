using System.Runtime.InteropServices;

namespace VeritasAgent.Services;

/// <summary>Update not installed yet, as Windows Update offers it to this machine.</summary>
internal sealed class WindowsPendingUpdate
{
    public string? UpdateId { get; set; }
    public int? Revision { get; set; }
    public string Title { get; set; } = "";
    public string? Kb { get; set; }
    /// <summary>software | driver</summary>
    public string Kind { get; set; } = "software";
    /// <summary>security, critical, definition, driver, update, rollup, upgrade… (see WindowsUpdateClassification)</summary>
    public string Classification { get; set; } = "other";
    public string? ClassificationName { get; set; }
    public string? Product { get; set; }
    public List<string> Categories { get; set; } = new();
    /// <summary>MSRC severity: Critical, Important, Moderate, Low.</summary>
    public string? Severity { get; set; }
    public List<string> Cves { get; set; } = new();
    /// <summary>Last publication of the update by Microsoft (LastDeploymentChangeTime).</summary>
    public DateTime? ReleasedAtUtc { get; set; }
    public double? SizeMB { get; set; }
    public bool RebootLikely { get; set; }
    public bool Downloaded { get; set; }
    /// <summary>Optional update (BrowseOnly): previews, optional drivers; Windows does not install it by itself.</summary>
    public bool Optional { get; set; }
}

/// <summary>Line of the Windows Update history (IUpdateSearcher.QueryHistory).</summary>
internal sealed class WindowsUpdateHistoryItem
{
    public DateTime DateUtc { get; set; }
    public string Title { get; set; } = "";
    public string? Kb { get; set; }
    public string? UpdateId { get; set; }
    /// <summary>install | uninstall</summary>
    public string Operation { get; set; } = "install";
    /// <summary>succeeded, succeededWithErrors, failed, aborted, inProgress, notStarted</summary>
    public string Result { get; set; } = "succeeded";
    /// <summary>Error code (0x8024…) of a failed operation.</summary>
    public string? ErrorCode { get; set; }
    public string Classification { get; set; } = "other";
}

internal sealed class WindowsUpdateScanData
{
    public List<WindowsPendingUpdate> Updates { get; set; } = new();
    /// <summary>Most recent first, without antivirus definitions.</summary>
    public List<WindowsUpdateHistoryItem> History { get; set; } = new();
    public DateTime? LastDefinitionUpdateAtUtc { get; set; }
    /// <summary>Windows' own automatic search / install (IAutomaticUpdates2.Results).</summary>
    public DateTime? WindowsLastSearchSuccessAtUtc { get; set; }
    public DateTime? WindowsLastInstallSuccessAtUtc { get; set; }
    /// <summary>"Receive updates for other Microsoft products" (Microsoft Update service registered).</summary>
    public bool? MicrosoftUpdate { get; set; }
}

/// <summary>
/// Windows Update Agent COM API (same source as the Settings app, WSUS or Windows Update for
/// Business). Must run on an STA thread: <see cref="WindowsUpdateMonitor"/> owns the thread and the schedule.
/// </summary>
internal static class WindowsUpdateScanner
{
    private const int MaxUpdates = 300;
    private const int MaxHistoryRead = 400;
    private const int MaxHistoryKept = 40;
    private const string MicrosoftUpdateServiceId = "7971f918-a847-4430-9279-4a52d1efe18d";

    /// <summary>Full scan; throws (COMException…) when Windows Update cannot search.</summary>
    public static WindowsUpdateScanData Scan()
    {
        var sessionType = Type.GetTypeFromProgID("Microsoft.Update.Session")
            ?? throw new InvalidOperationException("Windows Update Agent unavailable");
        dynamic? session = null;
        try
        {
            session = Activator.CreateInstance(sessionType) ?? throw new InvalidOperationException("Windows Update Agent unavailable");
            session.ClientApplicationID = "Veritas Agent";
            dynamic searcher = session.CreateUpdateSearcher();

            var data = new WindowsUpdateScanData();
            // Uses the configured source (Windows Update, Microsoft Update, WSUS, WUfB).
            dynamic search = searcher.Search("IsInstalled=0 and IsHidden=0");
            dynamic updates = search.Updates;
            int count = updates.Count;
            for (var i = 0; i < count && i < MaxUpdates; i++)
            {
                try
                {
                    data.Updates.Add(ReadUpdate(updates.Item(i)));
                }
                catch
                {
                    // one unreadable update must not lose the others
                }
            }

            ReadHistory(searcher, data);
            ReadAutomaticUpdatesResults(data);
            data.MicrosoftUpdate = ReadMicrosoftUpdateRegistration();
            return data;
        }
        finally
        {
            if (session is not null && Marshal.IsComObject(session))
            {
                try { Marshal.FinalReleaseComObject(session); } catch { /* ignore */ }
            }
        }
    }

    private static WindowsPendingUpdate ReadUpdate(dynamic update)
    {
        string title = "";
        try { title = update.Title ?? ""; } catch { /* ignore */ }
        var item = new WindowsPendingUpdate { Title = title };
        try { item.UpdateId = update.Identity.UpdateID; } catch { /* ignore */ }
        try { item.Revision = update.Identity.RevisionNumber; } catch { /* ignore */ }
        try { item.Kind = (int)update.Type == 2 ? "driver" : "software"; } catch { /* ignore */ }

        object? categories = null;
        try { categories = update.Categories; } catch { /* ignore */ }
        var info = WindowsUpdateClassification.Read(categories);
        item.Classification = item.Kind == "driver" ? "driver" : info.Classification;
        item.ClassificationName = info.ClassificationName;
        item.Product = info.Products.Count == 1 ? info.Products[0] : null;
        item.Categories = info.Names;
        item.Kb = WindowsUpdateClassification.ReadKb((object)update, title);

        try
        {
            string? severity = update.MsrcSeverity;
            item.Severity = string.IsNullOrWhiteSpace(severity) ? null : severity.Trim();
        }
        catch { /* not always present */ }
        try
        {
            dynamic cves = update.CveIDs;
            int n = cves.Count;
            for (var k = 0; k < n; k++)
            {
                string cve = cves.Item(k);
                if (!string.IsNullOrWhiteSpace(cve)) item.Cves.Add(cve.Trim().ToUpperInvariant());
            }
        }
        catch { /* ignore */ }
        try
        {
            DateTime released = update.LastDeploymentChangeTime;
            if (released.Year > 2000) item.ReleasedAtUtc = DateTime.SpecifyKind(released, DateTimeKind.Utc);
        }
        catch { /* ignore */ }
        try
        {
            decimal size = update.MaxDownloadSize;
            if (size > 0) item.SizeMB = Math.Round((double)size / 1024d / 1024d, 1);
        }
        catch { /* ignore */ }
        try { item.RebootLikely = update.InstallationBehavior.RebootBehavior != 0; } catch { /* ignore */ }
        try { item.Downloaded = update.IsDownloaded; } catch { /* ignore */ }
        try { item.Optional = update.BrowseOnly; } catch { /* ignore */ }
        return item;
    }

    private static void ReadHistory(dynamic searcher, WindowsUpdateScanData data)
    {
        int total;
        try { total = searcher.GetTotalHistoryCount(); }
        catch { return; }
        if (total <= 0) return;

        dynamic entries = searcher.QueryHistory(0, Math.Min(total, MaxHistoryRead));
        int count = entries.Count;
        for (var i = 0; i < count; i++)
        {
            try
            {
                dynamic entry = entries.Item(i);
                string title = "";
                try { title = entry.Title ?? ""; } catch { /* ignore */ }
                // Store apps fill the history (dozens a week) and are not Windows updates.
                if (string.IsNullOrWhiteSpace(title) || WindowsUpdateClassification.IsStoreApp(title)) continue;

                DateTime date = entry.Date;
                date = DateTime.SpecifyKind(date, DateTimeKind.Utc);
                int resultCode = entry.ResultCode;
                object? categories = null;
                try { categories = entry.Categories; } catch { /* IUpdateHistoryEntry2 only */ }
                var info = WindowsUpdateClassification.Read(categories);
                var kb = WindowsUpdateClassification.KbFromTitle(title);

                if (WindowsUpdateClassification.IsDefinition(info.Classification, kb))
                {
                    if (resultCode is 2 or 3 && (data.LastDefinitionUpdateAtUtc is null || date > data.LastDefinitionUpdateAtUtc))
                        data.LastDefinitionUpdateAtUtc = date;
                    continue;
                }

                string? updateId = null;
                try { updateId = entry.UpdateIdentity.UpdateID; } catch { /* ignore */ }
                int operation = 1;
                try { operation = entry.Operation; } catch { /* ignore */ }
                int hresult = 0;
                try { hresult = entry.HResult; } catch { /* ignore */ }

                data.History.Add(new WindowsUpdateHistoryItem
                {
                    DateUtc = date,
                    Title = title,
                    Kb = kb,
                    UpdateId = updateId,
                    Operation = operation == 2 ? "uninstall" : "install",
                    Result = resultCode switch
                    {
                        0 => "notStarted",
                        1 => "inProgress",
                        2 => "succeeded",
                        3 => "succeededWithErrors",
                        4 => "failed",
                        5 => "aborted",
                        _ => "unknown"
                    },
                    ErrorCode = resultCode is 4 or 5 && hresult != 0 ? $"0x{hresult:X8}" : null,
                    Classification = info.Classification
                });
            }
            catch
            {
                // skip unreadable entry
            }
        }
        // Newest first; QueryHistory does not document its order.
        data.History.Sort((a, b) => b.DateUtc.CompareTo(a.DateUtc));
        if (data.History.Count > MaxHistoryKept)
            data.History.RemoveRange(MaxHistoryKept, data.History.Count - MaxHistoryKept);
    }

    private static void ReadAutomaticUpdatesResults(WindowsUpdateScanData data)
    {
        var type = Type.GetTypeFromProgID("Microsoft.Update.AutoUpdate");
        if (type is null) return;
        dynamic? au = null;
        try
        {
            au = Activator.CreateInstance(type);
            if (au is null) return;
            dynamic results = au.Results;
            data.WindowsLastSearchSuccessAtUtc = AsUtc(results.LastSearchSuccessDate);
            data.WindowsLastInstallSuccessAtUtc = AsUtc(results.LastInstallationSuccessDate);
        }
        catch
        {
            // IAutomaticUpdates2 missing (very old builds) or access denied
        }
        finally
        {
            if (au is not null && Marshal.IsComObject(au))
            {
                try { Marshal.FinalReleaseComObject(au); } catch { /* ignore */ }
            }
        }
    }

    private static bool? ReadMicrosoftUpdateRegistration()
    {
        var type = Type.GetTypeFromProgID("Microsoft.Update.ServiceManager");
        if (type is null) return null;
        dynamic? manager = null;
        try
        {
            manager = Activator.CreateInstance(type);
            if (manager is null) return null;
            dynamic services = manager.Services;
            int n = services.Count;
            for (var i = 0; i < n; i++)
            {
                string id = services.Item(i).ServiceID;
                if (string.Equals(id, MicrosoftUpdateServiceId, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }
        catch
        {
            return null;
        }
        finally
        {
            if (manager is not null && Marshal.IsComObject(manager))
            {
                try { Marshal.FinalReleaseComObject(manager); } catch { /* ignore */ }
            }
        }
    }

    private static DateTime? AsUtc(object? value) =>
        value is DateTime d && d.Year > 2000 ? DateTime.SpecifyKind(d, DateTimeKind.Utc) : null;
}
