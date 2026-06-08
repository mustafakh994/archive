namespace FormsManagementApi.Configuration;

public class MistralOcrSettings
{
    public const string SectionName = "MistralOcr";

    public string ApiKey { get; set; } = string.Empty;
    public string BaseUrl { get; set; } = "https://api.mistral.ai";
    public string Model { get; set; } = "mistral-ocr-latest";
    public string PublicFileBaseUrl { get; set; } = string.Empty;
    public int TimeoutSeconds { get; set; } = 120;
}
