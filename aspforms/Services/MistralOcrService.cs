using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FormsManagementApi.Configuration;
using FormsManagementApi.Data;
using FormsManagementApi.DTOs;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Bmp;
using SixLabors.ImageSharp.Formats.Gif;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Tiff;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

namespace FormsManagementApi.Services;

public class MistralOcrService : IMistralOcrService
{
    private const string DefaultTableFormat = "markdown";
    private const string DefaultConfidenceGranularity = "word";
    private const int WeakResultMinChars = 180;

    private static readonly HashSet<string> ImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tiff", ".tif", ".avif"
    };

    private static readonly HashSet<string> DocumentExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".doc", ".docx", ".ppt", ".pptx"
    };

    private readonly HttpClient _httpClient;
    private readonly ApplicationDbContext _db;
    private readonly MistralOcrSettings _settings;
    private readonly ILogger<MistralOcrService> _logger;

    public MistralOcrService(
        HttpClient httpClient,
        ApplicationDbContext db,
        IOptions<MistralOcrSettings> settings,
        ILogger<MistralOcrService> logger)
    {
        _httpClient = httpClient;
        _db = db;
        _settings = settings.Value;
        _logger = logger;
    }

    public async Task<ApiResponse<JsonElement>> ProcessFileAsync(Guid fileId, OcrProcessRequestDto request)
    {
        if (!TryValidateSettings(out var settingsError))
        {
            return ApiResponse<JsonElement>.ErrorResponse(settingsError);
        }

        var file = await _db.FileAttachments.AsNoTracking()
            .FirstOrDefaultAsync(x => x.Id == fileId && !x.IsDeleted);
        if (file == null)
        {
            return ApiResponse<JsonElement>.ErrorResponse("Attachment not found.");
        }

        if (!TryResolveDocumentReference(file, out var document, out var docError))
        {
            return ApiResponse<JsonElement>.ErrorResponse(docError);
        }

        var normalizedRequest = NormalizeRequest(request);
        var model = string.IsNullOrWhiteSpace(normalizedRequest.Model) ? _settings.Model : normalizedRequest.Model.Trim();
        var payload = BuildSingleOcrPayload(model, document, normalizedRequest);

        var apiResponse = await SendMistralAsync(HttpMethod.Post, "v1/ocr", payload);
        if (!apiResponse.Success || apiResponse.Data.ValueKind == JsonValueKind.Undefined)
        {
            return apiResponse;
        }

        return ApiResponse<JsonElement>.SuccessResponse(apiResponse.Data, "OCR completed.");
    }

    public async Task<ApiResponse<JsonElement>> ProcessAttachmentUrlAsync(string attachmentUrl, OcrProcessRequestDto request, string? archiveToken = null)
    {
        if (!TryValidateSettings(out var settingsError))
        {
            return ApiResponse<JsonElement>.ErrorResponse(settingsError);
        }

        var resolved = await TryResolveDocumentFromAttachmentUrlAsync(attachmentUrl, archiveToken);
        if (!resolved.Ok)
        {
            return ApiResponse<JsonElement>.ErrorResponse(resolved.Error);
        }
        var document = resolved.Document;

        var normalizedRequest = NormalizeRequest(request);
        var model = string.IsNullOrWhiteSpace(normalizedRequest.Model) ? _settings.Model : normalizedRequest.Model.Trim();
        var payload = BuildSingleOcrPayload(model, document, normalizedRequest);
        var apiResponse = await SendMistralAsync(HttpMethod.Post, "v1/ocr", payload);
        if (!apiResponse.Success || apiResponse.Data.ValueKind == JsonValueKind.Undefined)
        {
            return apiResponse;
        }

        // Retry once with inline-enhanced image when result looks weak and we can fetch file bytes.
        if (LooksLikeWeakOcrResult(apiResponse.Data))
        {
            var absoluteUrl = BuildAbsoluteUrl(attachmentUrl.Trim());
            if (!string.IsNullOrWhiteSpace(archiveToken) && !string.IsNullOrWhiteSpace(absoluteUrl))
            {
                var retryDocument = await TryBuildDataUriDocumentAsync(absoluteUrl, archiveToken, optimizeForOcr: true);
                if (retryDocument.Ok)
                {
                    var retryPayload = BuildSingleOcrPayload(model, retryDocument.Document, normalizedRequest);
                    var retryResponse = await SendMistralAsync(HttpMethod.Post, "v1/ocr", retryPayload);
                    if (retryResponse.Success &&
                        retryResponse.Data.ValueKind != JsonValueKind.Undefined &&
                        GetExtractedMarkdownLength(retryResponse.Data) > GetExtractedMarkdownLength(apiResponse.Data))
                    {
                        _logger.LogInformation("OCR retry with optimized inline image improved extracted text length for URL {AttachmentUrl}.", attachmentUrl);
                        return ApiResponse<JsonElement>.SuccessResponse(retryResponse.Data, "OCR completed.");
                    }
                }
            }
        }

        return ApiResponse<JsonElement>.SuccessResponse(apiResponse.Data, "OCR completed.");
    }

    private async Task<(bool Ok, object Document, string Error)> TryResolveDocumentFromAttachmentUrlAsync(string attachmentUrl, string? archiveToken)
    {
        if (!TryResolveDocumentFromAttachmentUrl(attachmentUrl, out var urlDocument, out var urlError))
        {
            return (false, new { }, urlError);
        }

        var document = urlDocument;
        if (string.IsNullOrWhiteSpace(archiveToken) ||
            !attachmentUrl.Contains("/api/attachments/download", StringComparison.OrdinalIgnoreCase))
        {
            return (true, document, string.Empty);
        }

        var absoluteUrl = BuildAbsoluteUrl(attachmentUrl.Trim());
        if (string.IsNullOrWhiteSpace(absoluteUrl))
        {
            return (true, document, string.Empty);
        }

        var dataUriResult = await TryBuildDataUriDocumentAsync(absoluteUrl, archiveToken, optimizeForOcr: true);
        if (!dataUriResult.Ok)
        {
            return (true, document, string.Empty);
        }

        return (true, dataUriResult.Document, string.Empty);
    }

    private async Task<(bool Ok, object Document)> TryBuildDataUriDocumentAsync(string absoluteUrl, string archiveToken, bool optimizeForOcr)
    {
        try
        {
            using var fileClient = new HttpClient
            {
                Timeout = TimeSpan.FromSeconds(Math.Max(10, _settings.TimeoutSeconds))
            };

            using var fileRequest = new HttpRequestMessage(HttpMethod.Get, absoluteUrl);
            fileRequest.Headers.Add("Cookie", $"archive_at={archiveToken}");
            fileRequest.Headers.Accept.ParseAdd("*/*");

            using var fileResponse = await fileClient.SendAsync(fileRequest);
            if (!fileResponse.IsSuccessStatusCode)
            {
                _logger.LogInformation(
                    "Could not fetch attachment URL {Url} with cookie for OCR fallback. Status {StatusCode}",
                    absoluteUrl,
                    (int)fileResponse.StatusCode);
                return (false, new { });
            }

            var bytes = await fileResponse.Content.ReadAsByteArrayAsync();
            if (bytes.Length == 0)
            {
                return (false, new { });
            }

            var extension = GetExtensionFromUrl(absoluteUrl);
            var mediaType = ResolveMediaType(extension, fileResponse.Content.Headers.ContentType?.MediaType);

            if (optimizeForOcr && ImageExtensions.Contains(extension))
            {
                var optimized = TryOptimizeImageForOcr(bytes, extension);
                if (optimized.Ok)
                {
                    bytes = optimized.Bytes;
                    mediaType = optimized.MediaType;
                }
            }

            var dataUri = $"data:{mediaType};base64,{Convert.ToBase64String(bytes)}";

            if (ImageExtensions.Contains(extension))
            {
                var imageDocument = new
                {
                    type = "image_url",
                    image_url = dataUri
                };
                return (true, imageDocument);
            }

            var fileDocument = new
            {
                type = "document_url",
                document_url = dataUri
            };
            return (true, fileDocument);
        }
        catch (Exception ex)
        {
            _logger.LogInformation(ex, "Could not inline attachment URL for OCR; falling back to URL mode.");
            return (false, new { });
        }
    }

    public async Task<ApiResponse<OcrBatchCreateResponseDto>> CreateBatchAsync(OcrBatchCreateRequestDto request)
    {
        if (!TryValidateSettings(out var settingsError))
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse(settingsError);
        }

        var normalizedIds = request.FileIds
            .Where(x => x != Guid.Empty)
            .Distinct()
            .ToList();
        var normalizedUrls = (request.AttachmentUrls ?? new List<string>())
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (normalizedIds.Count == 0 && normalizedUrls.Count == 0)
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse("fileIds or attachmentUrls is required.");
        }

        if (normalizedIds.Count + normalizedUrls.Count > 10000)
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse("Inline batch supports up to 10000 requests.");
        }

        var files = await _db.FileAttachments.AsNoTracking()
            .Where(x => normalizedIds.Contains(x.Id) && !x.IsDeleted)
            .ToListAsync();

        if (files.Count != normalizedIds.Count)
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse("One or more fileIds were not found.");
        }

        var normalizedRequest = NormalizeRequest(request);
        var model = string.IsNullOrWhiteSpace(normalizedRequest.Model) ? _settings.Model : normalizedRequest.Model.Trim();
        var lineItems = new List<object>(files.Count + normalizedUrls.Count);
        foreach (var file in files)
        {
            if (!TryResolveDocumentReference(file, out var document, out var docError))
            {
                return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse(
                    $"File {file.Id} cannot be sent to OCR: {docError}");
            }

            lineItems.Add(new
            {
                custom_id = file.Id.ToString(),
                body = BuildBatchLineBody(document, normalizedRequest)
            });
        }

        foreach (var url in normalizedUrls)
        {
            if (!TryResolveDocumentFromAttachmentUrl(url, out var document, out var docError))
            {
                return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse(
                    $"Attachment URL cannot be sent to OCR: {docError}");
            }

            lineItems.Add(new
            {
                custom_id = $"url:{lineItems.Count + 1}",
                body = BuildBatchLineBody(document, normalizedRequest)
            });
        }

        var metadata = request.Metadata ?? new Dictionary<string, string>();
        if (!metadata.ContainsKey("source"))
        {
            metadata["source"] = "archive-attachments";
        }

        var payload = new
        {
            requests = lineItems,
            model,
            endpoint = "/v1/ocr",
            metadata
        };

        var apiResponse = await SendMistralAsync(HttpMethod.Post, "v1/batch/jobs", payload);
        if (!apiResponse.Success)
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse(apiResponse.Message, apiResponse.Errors);
        }

        var raw = apiResponse.Data;
        var batchId = TryGetString(raw, "id") ?? string.Empty;
        var status = TryGetString(raw, "status") ?? "QUEUED";
        if (string.IsNullOrWhiteSpace(batchId))
        {
            return ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse("Mistral did not return a batch job id.");
        }

        var dto = new OcrBatchCreateResponseDto
        {
            BatchJobId = batchId,
            Status = status,
            RequestCount = lineItems.Count
        };
        return ApiResponse<OcrBatchCreateResponseDto>.SuccessResponse(dto, "OCR batch job created.");
    }

    public async Task<ApiResponse<OcrBatchStatusResponseDto>> GetBatchAsync(string batchJobId)
    {
        if (!TryValidateSettings(out var settingsError))
        {
            return ApiResponse<OcrBatchStatusResponseDto>.ErrorResponse(settingsError);
        }

        if (string.IsNullOrWhiteSpace(batchJobId))
        {
            return ApiResponse<OcrBatchStatusResponseDto>.ErrorResponse("batchJobId is required.");
        }

        var apiResponse = await SendMistralAsync(HttpMethod.Get, $"v1/batch/jobs/{batchJobId.Trim()}", payload: null);
        if (!apiResponse.Success)
        {
            return ApiResponse<OcrBatchStatusResponseDto>.ErrorResponse(apiResponse.Message, apiResponse.Errors);
        }

        var raw = apiResponse.Data;
        var dto = new OcrBatchStatusResponseDto
        {
            BatchJobId = TryGetString(raw, "id") ?? batchJobId,
            Status = TryGetString(raw, "status") ?? string.Empty,
            OutputFileId = TryGetString(raw, "output_file"),
            ErrorFileId = TryGetString(raw, "error_file"),
            Raw = raw
        };

        return ApiResponse<OcrBatchStatusResponseDto>.SuccessResponse(dto, "Batch status fetched.");
    }

    private object BuildSingleOcrPayload(string model, object document, OcrRequestOptions request)
    {
        return new
        {
            model,
            document,
            table_format = request.TableFormat,
            extract_header = request.ExtractHeader,
            extract_footer = request.ExtractFooter,
            include_image_base64 = request.IncludeImageBase64,
            confidence_scores_granularity = request.ConfidenceScoresGranularity
        };
    }

    private object BuildBatchLineBody(object document, OcrRequestOptions request)
    {
        return new
        {
            document,
            table_format = request.TableFormat,
            extract_header = request.ExtractHeader,
            extract_footer = request.ExtractFooter,
            include_image_base64 = request.IncludeImageBase64,
            confidence_scores_granularity = request.ConfidenceScoresGranularity
        };
    }

    private static OcrRequestOptions NormalizeRequest(OcrProcessRequestDto request)
    {
        return new OcrRequestOptions
        {
            Model = request.Model?.Trim(),
            TableFormat = string.IsNullOrWhiteSpace(request.TableFormat) ? DefaultTableFormat : request.TableFormat.Trim(),
            ExtractHeader = request.ExtractHeader ?? true,
            ExtractFooter = request.ExtractFooter ?? true,
            IncludeImageBase64 = request.IncludeImageBase64 ?? false,
            ConfidenceScoresGranularity = string.IsNullOrWhiteSpace(request.ConfidenceScoresGranularity)
                ? DefaultConfidenceGranularity
                : request.ConfidenceScoresGranularity.Trim()
        };
    }

    private async Task<ApiResponse<JsonElement>> SendMistralAsync(HttpMethod method, string path, object? payload)
    {
        try
        {
            using var request = new HttpRequestMessage(method, path.TrimStart('/'));
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _settings.ApiKey.Trim());
            if (payload != null)
            {
                request.Content = JsonContent.Create(payload);
            }

            using var response = await _httpClient.SendAsync(request);
            var body = await response.Content.ReadAsStringAsync();
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("Mistral API returned {StatusCode}. Body: {Body}", (int)response.StatusCode, body);
                return ApiResponse<JsonElement>.ErrorResponse($"Mistral API error: {(int)response.StatusCode}");
            }

            var parsed = JsonSerializer.Deserialize<JsonElement>(body);
            return ApiResponse<JsonElement>.SuccessResponse(parsed);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Mistral API call failed for path {Path}", path);
            return ApiResponse<JsonElement>.ErrorResponse("Failed to communicate with Mistral OCR API.");
        }
    }

    private bool TryResolveDocumentReference(Models.FileAttachment file, out object document, out string error)
    {
        document = new { };
        error = string.Empty;

        var extension = Path.GetExtension(file.OriginalFileName ?? file.FileName);
        var downloadUrl = BuildPublicDownloadUrl(file.Id);
        if (string.IsNullOrWhiteSpace(downloadUrl))
        {
            error = "MistralOcr:PublicFileBaseUrl is not configured.";
            return false;
        }

        if (ImageExtensions.Contains(extension))
        {
            document = new
            {
                type = "image_url",
                image_url = downloadUrl
            };
            return true;
        }

        if (DocumentExtensions.Contains(extension))
        {
            document = new
            {
                type = "document_url",
                document_url = downloadUrl
            };
            return true;
        }

        error = $"Unsupported attachment extension for OCR: {extension}";
        return false;
    }

    private bool TryResolveDocumentFromAttachmentUrl(string attachmentUrl, out object document, out string error)
    {
        document = new { };
        error = string.Empty;

        if (string.IsNullOrWhiteSpace(attachmentUrl))
        {
            error = "attachmentUrl is required.";
            return false;
        }

        var absoluteUrl = BuildAbsoluteUrl(attachmentUrl.Trim());
        if (string.IsNullOrWhiteSpace(absoluteUrl))
        {
            error = "Could not build absolute attachment URL.";
            return false;
        }

        var extension = GetExtensionFromUrl(absoluteUrl);
        if (ImageExtensions.Contains(extension))
        {
            document = new
            {
                type = "image_url",
                image_url = absoluteUrl
            };
            return true;
        }

        document = new
        {
            type = "document_url",
            document_url = absoluteUrl
        };
        return true;
    }

    private string BuildPublicDownloadUrl(Guid fileId)
    {
        var baseUrl = (_settings.PublicFileBaseUrl ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            return string.Empty;
        }

        return $"{baseUrl.TrimEnd('/')}/api/files/download/{fileId}";
    }

    private string BuildAbsoluteUrl(string urlOrPath)
    {
        if (Uri.TryCreate(urlOrPath, UriKind.Absolute, out var abs))
        {
            if (abs.Scheme.Equals(Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) ||
                abs.Scheme.Equals(Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase))
            {
                return abs.ToString();
            }
        }

        var baseUrl = (_settings.PublicFileBaseUrl ?? string.Empty).Trim();
        if (urlOrPath.StartsWith("/api/attachments/download", StringComparison.OrdinalIgnoreCase))
        {
            baseUrl = ResolveAttachmentPublicBaseUrl(baseUrl);
        }

        if (string.IsNullOrWhiteSpace(baseUrl))
        {
            return string.Empty;
        }

        return $"{baseUrl.TrimEnd('/')}/{urlOrPath.TrimStart('/')}";
    }

    private static string ResolveAttachmentPublicBaseUrl(string defaultBaseUrl)
    {
        if (!Uri.TryCreate(defaultBaseUrl, UriKind.Absolute, out var baseUri))
        {
            return defaultBaseUrl;
        }

        var host = baseUri.Host;
        string frontendHost;
        if (host.StartsWith("api.", StringComparison.OrdinalIgnoreCase))
        {
            frontendHost = host.Substring("api.".Length);
        }
        else if (host.StartsWith("api", StringComparison.OrdinalIgnoreCase) && host.Length > 3)
        {
            frontendHost = host.Substring(3);
        }
        else
        {
            return defaultBaseUrl;
        }

        var builder = new UriBuilder(baseUri)
        {
            Host = frontendHost
        };
        return builder.Uri.ToString().TrimEnd('/');
    }

    private static string GetExtensionFromUrl(string url)
    {
        try
        {
            var uri = new Uri(url, UriKind.Absolute);
            var fromPath = Path.GetExtension(uri.AbsolutePath ?? string.Empty);
            if (!string.IsNullOrWhiteSpace(fromPath))
            {
                return fromPath.ToLowerInvariant();
            }

            var query = QueryHelpers.ParseQuery(uri.Query);
            var fileParam = query.TryGetValue("file", out var fileValues) ? fileValues.ToString() : null;
            if (!string.IsNullOrWhiteSpace(fileParam))
            {
                return Path.GetExtension(fileParam).ToLowerInvariant();
            }
        }
        catch
        {
            // Ignore and fallback.
        }

        return string.Empty;
    }

    private static bool LooksLikeWeakOcrResult(JsonElement root)
    {
        return GetExtractedMarkdownLength(root) < WeakResultMinChars;
    }

    private static int GetExtractedMarkdownLength(JsonElement root)
    {
        if (!root.TryGetProperty("pages", out var pages) || pages.ValueKind != JsonValueKind.Array)
        {
            return 0;
        }

        var totalChars = 0;
        foreach (var page in pages.EnumerateArray())
        {
            if (!page.TryGetProperty("markdown", out var markdownElement))
            {
                continue;
            }

            var markdown = markdownElement.GetString();
            if (string.IsNullOrWhiteSpace(markdown))
            {
                continue;
            }

            totalChars += markdown.Trim().Length;
        }

        return totalChars;
    }

    private static (bool Ok, byte[] Bytes, string MediaType) TryOptimizeImageForOcr(byte[] sourceBytes, string extension)
    {
        try
        {
            var format = Image.DetectFormat(sourceBytes);
            using var image = Image.Load<Rgba32>(sourceBytes);
            image.Mutate(ctx =>
            {
                ctx.AutoOrient();
                ctx.Grayscale();
                ctx.Contrast(1.18f);
                ctx.Brightness(1.04f);
                ctx.GaussianSharpen(1.05f);
            });

            using var ms = new MemoryStream();
            var encoder = ResolveEncoder(extension, format);
            image.Save(ms, encoder);
            var mediaType = ResolveMediaType(extension, null);
            return (true, ms.ToArray(), mediaType);
        }
        catch
        {
            return (false, sourceBytes, ResolveMediaType(extension, null));
        }
    }

    private static IImageEncoder ResolveEncoder(string extension, IImageFormat? sourceFormat)
    {
        return extension.ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => new JpegEncoder
            {
                Quality = 95
            },
            ".png" => new PngEncoder(),
            ".webp" => new WebpEncoder(),
            ".bmp" => new BmpEncoder(),
            ".gif" => new GifEncoder(),
            ".tif" or ".tiff" => new TiffEncoder(),
            _ => sourceFormat?.DefaultMimeType switch
            {
                "image/jpeg" => new JpegEncoder { Quality = 95 },
                "image/png" => new PngEncoder(),
                "image/webp" => new WebpEncoder(),
                "image/bmp" => new BmpEncoder(),
                "image/gif" => new GifEncoder(),
                "image/tiff" => new TiffEncoder(),
                _ => new PngEncoder()
            }
        };
    }

    private bool TryValidateSettings(out string error)
    {
        if (string.IsNullOrWhiteSpace(_settings.ApiKey))
        {
            error = "Mistral OCR is not configured: missing MistralOcr:ApiKey.";
            return false;
        }

        if (string.IsNullOrWhiteSpace(_settings.PublicFileBaseUrl))
        {
            error = "Mistral OCR is not configured: missing MistralOcr:PublicFileBaseUrl.";
            return false;
        }

        error = string.Empty;
        return true;
    }

    private static string? TryGetString(JsonElement element, string propertyName)
    {
        if (!element.TryGetProperty(propertyName, out var value))
        {
            return null;
        }

        return value.ValueKind == JsonValueKind.String ? value.GetString() : value.ToString();
    }

    private static string ResolveMediaType(string extension, string? contentType)
    {
        if (!string.IsNullOrWhiteSpace(contentType) &&
            !contentType.Equals("application/octet-stream", StringComparison.OrdinalIgnoreCase))
        {
            return contentType;
        }

        return extension.ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => "image/jpeg",
            ".png" => "image/png",
            ".webp" => "image/webp",
            ".gif" => "image/gif",
            ".bmp" => "image/bmp",
            ".tif" or ".tiff" => "image/tiff",
            ".avif" => "image/avif",
            ".pdf" => "application/pdf",
            ".doc" => "application/msword",
            ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            ".ppt" => "application/vnd.ms-powerpoint",
            ".pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            _ => "application/octet-stream"
        };
    }

    private sealed class OcrRequestOptions
    {
        public string? Model { get; init; }
        public string TableFormat { get; init; } = DefaultTableFormat;
        public bool ExtractHeader { get; init; } = true;
        public bool ExtractFooter { get; init; } = true;
        public bool IncludeImageBase64 { get; init; }
        public string ConfidenceScoresGranularity { get; init; } = DefaultConfidenceGranularity;
    }
}
