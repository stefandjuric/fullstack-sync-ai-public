using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DocsBusinessRules.Api;

public record PublishRequest(
    [property: Required] string Title,
    [property: Range(1, 100)] int Quantity);

[ApiController]
[Route("api/admin/content")]
[Authorize(Roles = "Admin")]
public sealed class PublishController : ControllerBase
{
    [HttpPost("{id}/publish")]
    public IActionResult Publish(string id, [FromBody] PublishRequest request, ContentEntity entity)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
            return ValidationProblem();

        if (request.Quantity <= 0)
            return BadRequest("quantity");

        if (entity.OwnerId != User.Identity?.Name)
            return Forbid();

        if (entity.Status == ContentStatus.Published)
            return Conflict("Already published");

        entity.Status = ContentStatus.Published;
        return Ok();
    }

    [HttpDelete("{id}")]
    [Authorize(Policy = "CanDeleteContent")]
    public IActionResult Delete(string id) => NoContent();
}

public sealed class ContentEntity
{
    public string OwnerId { get; set; } = "";
    public ContentStatus Status { get; set; }
}

public enum ContentStatus
{
    Draft,
    Published,
}
