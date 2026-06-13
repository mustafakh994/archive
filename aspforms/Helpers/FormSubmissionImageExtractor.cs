using System.Text.Json;
using System.Text.RegularExpressions;

namespace FormsManagementApi.Helpers;

/// <summary>Extracts probable image attachment URLs from uploaded form submission JSON (shared with transcription).</summary>
public static class FormSubmissionImageExtractor
{
    public static List<string> ExtractFromResponseJson(string? responseDataJson)
    {
        var set = new HashSet<string>(StringComparer.Ordinal);
        if (string.IsNullOrWhiteSpace(responseDataJson))
        {
            return new List<string>();
        }

        try
        {
            using var doc = JsonDocument.Parse(responseDataJson);
            CollectImageUrls(doc.RootElement, set);
        }
        catch
        {
            // ignore malformed JSON
        }

        return set.ToList();
    }

    private static void CollectImageUrls(JsonElement element, HashSet<string> urls)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                foreach (var prop in element.EnumerateObject())
                {
                    CollectImageUrls(prop.Value, urls);
                }

                break;
            case JsonValueKind.Array:
                foreach (var item in element.EnumerateArray())
                {
                    CollectImageUrls(item, urls);
                }

                break;
            case JsonValueKind.String:
                var s = element.GetString();
                if (LooksLikeImageUrl(s))
                {
                    urls.Add(s!);
                }

                break;
        }
    }

    private static bool LooksLikeImageUrl(string? s)
    {
        if (string.IsNullOrWhiteSpace(s))
        {
            return false;
        }

        var t = s.Trim();
        if (t.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var lower = t.ToLowerInvariant();
        if (lower.EndsWith(".pdf"))
        {
            return false;
        }

        if (lower.Contains(".png") || lower.Contains(".jpg") || lower.Contains(".jpeg") || lower.Contains(".webp")
            || lower.Contains(".gif") || lower.Contains(".bmp") || lower.Contains(".tif"))
        {
            return true;
        }

        if (t.StartsWith("http", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (t.Contains("/api/attachments/", StringComparison.OrdinalIgnoreCase)
            || t.Contains("/api/files/download/", StringComparison.OrdinalIgnoreCase)
            || t.StartsWith("/uploads/", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        if (t.Length > 120 && !t.Contains(' ', StringComparison.Ordinal) && Base64Like(t))
        {
            return true;
        }

        return false;
    }

    private static bool Base64Like(string t)
    {
        if (t.Length < 80)
        {
            return false;
        }

        return Regex.IsMatch(t, @"^[A-Za-z0-9+/=\r\n]+$", RegexOptions.CultureInvariant);
    }
}
