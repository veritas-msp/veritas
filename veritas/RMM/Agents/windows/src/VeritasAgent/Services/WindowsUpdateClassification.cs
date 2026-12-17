using System.Text.RegularExpressions;

namespace VeritasAgent.Services;

/// <summary>
/// Windows Update classifications read from their fixed category ids: category names are
/// translated with the OS ("Security Updates", "Mises à jour de la sécurité", "Sicherheitsupdates"…).
/// </summary>
internal static partial class WindowsUpdateClassification
{
    private static readonly Dictionary<string, string> ById = new(StringComparer.OrdinalIgnoreCase)
    {
        ["0fa1201d-4330-4fa8-8ae9-b877473b6441"] = "security",
        ["e6cf1350-c01b-414d-a61f-263d14d133b4"] = "critical",
        ["e0789628-ce08-4437-be74-2495b842f43b"] = "definition",
        ["ebfc1fc5-71a4-4f7b-9aca-3b9a503104a0"] = "driver",
        ["b54e7d24-7add-428f-8b75-90a396fa584f"] = "featurepack",
        ["68c5b0a3-d1a6-4553-ae49-01d3a7827828"] = "servicepack",
        ["b4832bd8-e735-4761-8daf-37f882276dab"] = "tool",
        ["28bc880e-0592-4cbf-8f95-c79b17911d5f"] = "rollup",
        ["cd5ffd1e-e932-4e3a-bf74-18bf0b1bbd83"] = "update",
        ["3689bdc8-b205-4af4-8d4a-a63924c5e9d5"] = "upgrade",
    };

    /// <summary>
    /// Antivirus updates, several times a day on their own, never shown as pending work:
    /// Defender security intelligence (KB2267602, KB915597), Defender platform (KB4052623),
    /// Security Essentials (KB2461484).
    /// </summary>
    private static readonly HashSet<string> AntivirusKbs = new(StringComparer.OrdinalIgnoreCase)
    {
        "KB2267602", "KB915597", "KB4052623", "KB2461484"
    };

    /// <param name="Products">Product categories (Windows 11, .NET Framework…); the malicious software removal tool lists a dozen.</param>
    internal sealed record Info(string Classification, string? ClassificationName, List<string> Products, List<string> Names);

    /// <summary>Reads an ICategoryCollection (IUpdate.Categories, IUpdateHistoryEntry2.Categories).</summary>
    public static Info Read(object? categories)
    {
        var classification = "other";
        string? classificationName = null;
        var products = new List<string>();
        var names = new List<string>();
        if (categories is null) return new Info(classification, null, products, names);
        try
        {
            dynamic cats = categories;
            int count = cats.Count;
            for (var i = 0; i < count; i++)
            {
                dynamic category = cats.Item(i);
                string? id = null, type = null, name = null;
                try { id = category.CategoryID; } catch { /* ignore */ }
                try { type = category.Type; } catch { /* ignore */ }
                try { name = category.Name; } catch { /* ignore */ }
                if (!string.IsNullOrWhiteSpace(name)) names.Add(name!);
                if (id is not null && ById.TryGetValue(id, out var key))
                {
                    classification = key;
                    classificationName = name;
                }
                else if (!string.IsNullOrWhiteSpace(name) && string.Equals(type, "Product", StringComparison.OrdinalIgnoreCase))
                {
                    products.Add(name!);
                }
            }
        }
        catch
        {
            // categories unavailable: keep "other"
        }
        return new Info(classification, classificationName, products, names);
    }

    /// <summary>Fixes a vulnerability: Security Updates classification or an MSRC severity.</summary>
    public static bool IsSecurity(string classification, string? msrcSeverity) =>
        classification == "security" || !string.IsNullOrWhiteSpace(msrcSeverity);

    /// <summary>"Security only" installs: security, critical fixes and antivirus definitions (unchanged since 1.2).</summary>
    public static bool InSecurityScope(string classification, string? msrcSeverity) =>
        IsSecurity(classification, msrcSeverity) || classification is "critical" or "definition";

    /// <summary>Antivirus definition or engine update, from its classification or, without categories, its KB.</summary>
    public static bool IsDefinition(string classification, string? kb) =>
        classification == "definition" || (kb is not null && AntivirusKbs.Contains(kb));

    /// <summary>Microsoft Store app delivered through Windows Update ("9NRZT3Q9R3DL-Microsoft.WindowsAppRuntime.2").</summary>
    public static bool IsStoreApp(string? title) => !string.IsNullOrEmpty(title) && StoreAppRegex().IsMatch(title);

    /// <summary>First KB of the update (KBArticleIDs, else found in the title), as "KB5048667".</summary>
    public static string? ReadKb(object update, string? title)
    {
        try
        {
            dynamic u = update;
            dynamic ids = u.KBArticleIDs;
            int n = ids.Count;
            if (n > 0) return NormalizeKb((string)ids.Item(0));
        }
        catch { /* ignore */ }
        return KbFromTitle(title);
    }

    /// <summary>KB number in a title: "KB5048667", and the French "Ko4052623" / "2267602 Ko".</summary>
    public static string? KbFromTitle(string? title)
    {
        if (string.IsNullOrEmpty(title)) return null;
        var match = KbRegex().Match(title);
        if (!match.Success) return null;
        var digits = match.Groups[1].Success ? match.Groups[1].Value : match.Groups[2].Value;
        return "KB" + digits;
    }

    public static string? NormalizeKb(string? kb)
    {
        if (string.IsNullOrWhiteSpace(kb)) return null;
        var digits = new string(kb.Where(char.IsDigit).ToArray());
        return digits.Length == 0 ? null : "KB" + digits;
    }

    [GeneratedRegex(@"\b(?:KB|Ko)\s?(\d{6,8})\b|\b(\d{6,8})\s?Ko\b", RegexOptions.IgnoreCase)]
    private static partial Regex KbRegex();

    [GeneratedRegex(@"^[0-9A-Z]{12}-")]
    private static partial Regex StoreAppRegex();
}
