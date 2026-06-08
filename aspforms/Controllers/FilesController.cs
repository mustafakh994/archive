using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using FormsManagementApi.DTOs;
using FormsManagementApi.Services;
using FormsManagementApi.Middleware;
using FormsManagementApi.Data;
using FormsManagementApi.Models;

namespace FormsManagementApi.Controllers;

[ApiController]
[Route("api/[controller]")]
public class FilesController : ControllerBase
{
    private readonly IFileService _fileService;
    private readonly IMistralOcrService _mistralOcrService;
    private readonly ApplicationDbContext _dbContext;
    private readonly ILogger<FilesController> _logger;

    public FilesController(
        IFileService fileService,
        IMistralOcrService mistralOcrService,
        ApplicationDbContext dbContext,
        ILogger<FilesController> logger)
    {
        _fileService = fileService;
        _mistralOcrService = mistralOcrService;
        _dbContext = dbContext;
        _logger = logger;
    }

    /// <summary>
    /// Upload a file for form attachments
    /// </summary>
    [HttpPost("upload")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<FileUploadDto>>> UploadFile(IFormFile file, [FromForm] string? description = null)
    {
        try
        {
            if (file == null || file.Length == 0)
            {
                return BadRequest(ApiResponse<FileUploadDto>.ErrorResponse("No file provided or file is empty."));
            }

            var userId = HttpContext.GetUserId();
            var departmentId = HttpContext.GetDepartmentId();

            if (!userId.HasValue)
            {
                return BadRequest(ApiResponse<FileUploadDto>.ErrorResponse("User ID is required."));
            }

            var result = await _fileService.UploadFileAsync(file, userId.Value, departmentId, description);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error uploading file");
            return StatusCode(500, ApiResponse<FileUploadDto>.ErrorResponse("An error occurred while uploading the file."));
        }
    }

    /// <summary>
    /// Upload multiple files for form attachments
    /// </summary>
    [HttpPost("upload-multiple")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<List<FileUploadDto>>>> UploadMultipleFiles(List<IFormFile> files, [FromForm] string? description = null)
    {
        try
        {
            if (files == null || !files.Any())
            {
                return BadRequest(ApiResponse<List<FileUploadDto>>.ErrorResponse("No files provided."));
            }

            var userId = HttpContext.GetUserId();
            var departmentId = HttpContext.GetDepartmentId();

            if (!userId.HasValue)
            {
                return BadRequest(ApiResponse<List<FileUploadDto>>.ErrorResponse("User ID is required."));
            }

            var result = await _fileService.UploadMultipleFilesAsync(files, userId.Value, departmentId, description);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error uploading multiple files");
            return StatusCode(500, ApiResponse<List<FileUploadDto>>.ErrorResponse("An error occurred while uploading the files."));
        }
    }

    /// <summary>
    /// Download a file by ID
    /// </summary>
    [HttpGet("download/{fileId}")]
    public async Task<IActionResult> DownloadFile(Guid fileId)
    {
        try
        {
            var result = await _fileService.GetFileAsync(fileId);

            if (!result.Success || result.Data == null)
            {
                return NotFound();
            }

            var fileInfo = result.Data;
            var fileBytes = await _fileService.GetFileBytesAsync(fileInfo.FilePath);

            if (fileBytes == null)
            {
                return NotFound();
            }

            return File(fileBytes, fileInfo.ContentType, fileInfo.OriginalFileName);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error downloading file {FileId}", fileId);
            return StatusCode(500);
        }
    }

    /// <summary>
    /// Download a file by stored filename (legacy mobile compatibility).
    /// </summary>
    [HttpGet("download/by-name/{fileName}")]
    public async Task<IActionResult> DownloadFileByStoredName(string fileName)
    {
        try
        {
            var result = await _fileService.GetFileByStoredNameAsync(fileName);

            if (!result.Success || result.Data == null)
            {
                return NotFound();
            }

            var fileInfo = result.Data;
            var fileBytes = await _fileService.GetFileBytesAsync(fileInfo.FilePath);

            if (fileBytes == null)
            {
                return NotFound();
            }

            return File(fileBytes, fileInfo.ContentType, fileInfo.OriginalFileName);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error downloading file by stored name {FileName}", fileName);
            return StatusCode(500);
        }
    }

    /// <summary>
    /// Get file information by ID
    /// </summary>
    [HttpGet("{fileId}")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<FileInfoDto>>> GetFileInfo(Guid fileId)
    {
        try
        {
            var result = await _fileService.GetFileAsync(fileId);

            if (!result.Success)
            {
                return NotFound(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting file info {FileId}", fileId);
            return StatusCode(500, ApiResponse<FileInfoDto>.ErrorResponse("An error occurred while retrieving file information."));
        }
    }

    /// <summary>
    /// Delete a file by ID
    /// </summary>
    [HttpDelete("{fileId}")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<bool>>> DeleteFile(Guid fileId)
    {
        try
        {
            var userId = HttpContext.GetUserId();
            var isSuperAdmin = HttpContext.IsSuperAdmin();

            if (!userId.HasValue)
            {
                return BadRequest(ApiResponse<bool>.ErrorResponse("User ID is required."));
            }

            var result = await _fileService.DeleteFileAsync(fileId, userId.Value, isSuperAdmin);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error deleting file {FileId}", fileId);
            return StatusCode(500, ApiResponse<bool>.ErrorResponse("An error occurred while deleting the file."));
        }
    }

    /// <summary>
    /// Get files uploaded by current user
    /// </summary>
    [HttpGet("my-files")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<PagedResult<FileInfoDto>>>> GetMyFiles([FromQuery] PaginationDto pagination)
    {
        try
        {
            var userId = HttpContext.GetUserId();
            
            if (!userId.HasValue)
            {
                return BadRequest(ApiResponse<PagedResult<FileInfoDto>>.ErrorResponse("User ID is required."));
            }

            var result = await _fileService.GetUserFilesAsync(userId.Value, pagination);

            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error getting user files");
            return StatusCode(500, ApiResponse<PagedResult<FileInfoDto>>.ErrorResponse("An error occurred while retrieving files."));
        }
    }

    /// <summary>
    /// Run OCR for a single uploaded attachment using Mistral OCR.
    /// </summary>
    [HttpPost("ocr/{fileId:guid}")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<System.Text.Json.JsonElement>>> RunOcr(Guid fileId, [FromBody] OcrProcessRequestDto? request = null)
    {
        try
        {
            var result = await _mistralOcrService.ProcessFileAsync(fileId, request ?? new OcrProcessRequestDto());
            if (!result.Success)
            {
                return BadRequest(result);
            }

            await SaveOcrResultAsync(request?.SubmissionId, request?.AttachmentUrl, result.Data, request?.Model);
            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error running OCR for file {FileId}", fileId);
            return StatusCode(500, ApiResponse<System.Text.Json.JsonElement>.ErrorResponse("An error occurred while running OCR."));
        }
    }

    /// <summary>
    /// Run OCR for a single attachment URL (e.g. /api/attachments/download?...).
    /// </summary>
    [HttpPost("ocr/by-url")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<System.Text.Json.JsonElement>>> RunOcrByUrl([FromBody] OcrProcessRequestDto request)
    {
        try
        {
            var attachmentUrl = request.AttachmentUrl?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(attachmentUrl))
            {
                return BadRequest(ApiResponse<System.Text.Json.JsonElement>.ErrorResponse("attachmentUrl is required."));
            }

            var archiveToken = Request.Headers["X-Archive-At"].FirstOrDefault();
            var result = await _mistralOcrService.ProcessAttachmentUrlAsync(attachmentUrl, request, archiveToken);
            if (!result.Success)
            {
                return BadRequest(result);
            }

            await SaveOcrResultAsync(request.SubmissionId, attachmentUrl, result.Data, request.Model);
            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error running OCR for attachment URL");
            return StatusCode(500, ApiResponse<System.Text.Json.JsonElement>.ErrorResponse("An error occurred while running OCR."));
        }
    }

    /// <summary>
    /// Create an asynchronous batch OCR job for uploaded attachments.
    /// </summary>
    [HttpPost("ocr/batch")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<OcrBatchCreateResponseDto>>> CreateOcrBatch([FromBody] OcrBatchCreateRequestDto request)
    {
        try
        {
            var result = await _mistralOcrService.CreateBatchAsync(request);
            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error creating OCR batch");
            return StatusCode(500, ApiResponse<OcrBatchCreateResponseDto>.ErrorResponse("An error occurred while creating OCR batch."));
        }
    }

    /// <summary>
    /// Check status of an OCR batch job.
    /// </summary>
    [HttpGet("ocr/batch/{batchJobId}")]
    [Authorize]
    public async Task<ActionResult<ApiResponse<OcrBatchStatusResponseDto>>> GetOcrBatch(string batchJobId)
    {
        try
        {
            var result = await _mistralOcrService.GetBatchAsync(batchJobId);
            if (!result.Success)
            {
                return BadRequest(result);
            }

            return Ok(result);
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Error fetching OCR batch status {BatchJobId}", batchJobId);
            return StatusCode(500, ApiResponse<OcrBatchStatusResponseDto>.ErrorResponse("An error occurred while fetching OCR batch status."));
        }
    }

    private async Task SaveOcrResultAsync(Guid? submissionId, string? attachmentUrl, JsonElement? rawResult, string? requestedModel)
    {
        if (!submissionId.HasValue || rawResult is null)
        {
            return;
        }

        var submissionExists = await _dbContext.FormSubmissions.AnyAsync(s => s.Id == submissionId.Value);
        if (!submissionExists)
        {
            _logger.LogWarning("Skipping OCR result persistence because submission {SubmissionId} was not found.", submissionId.Value);
            return;
        }

        var raw = rawResult.Value;
        var preview = ExtractPreviewText(raw);
        var model = requestedModel;
        if (string.IsNullOrWhiteSpace(model) && raw.TryGetProperty("model", out var modelElement))
        {
            model = modelElement.GetString();
        }

        var entity = new OcrSubmissionResult
        {
            SubmissionId = submissionId.Value,
            AttachmentUrl = attachmentUrl,
            OcrModel = model,
            Status = "completed",
            RawResultJson = raw.GetRawText(),
            ExtractedTextPreview = preview,
            CreatedAt = DateTimeOffset.UtcNow,
        };

        _dbContext.OcrSubmissionResults.Add(entity);
        await _dbContext.SaveChangesAsync();
    }

    private static string? ExtractPreviewText(JsonElement root)
    {
        if (!root.TryGetProperty("pages", out var pages) || pages.ValueKind != JsonValueKind.Array)
        {
            return null;
        }

        var chunks = new List<string>();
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

            chunks.Add(markdown.Trim());
            if (chunks.Count >= 3)
            {
                break;
            }
        }

        if (chunks.Count == 0)
        {
            return null;
        }

        var combined = string.Join("\n\n", chunks);
        return combined.Length <= 5000 ? combined : combined[..5000];
    }
}