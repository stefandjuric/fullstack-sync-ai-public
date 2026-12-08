using System.ComponentModel.DataAnnotations;
using DocsFeatureDiscovery.Api.Shared;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DocsFeatureDiscovery.Api.Admin;

public record CreateContentRequest(
    [property: Required] string Title,
    string? Body,
    NoteDto? Meta);

public record PublishContentRequest(
    [property: Required] string Title,
    NoteDto? Meta);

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

[ApiController]
[Route("api/admin/content")]
[Authorize(Roles = "Admin")]
public sealed class ContentController : ControllerBase
{
    private readonly AuthService _auth;

    public ContentController(AuthService auth) => _auth = auth;

    [HttpPost]
    public IActionResult Create([FromBody] CreateContentRequest request)
    {
        if (!_auth.IsAuthenticated(User.Identity?.Name))
            return Unauthorized();

        if (string.IsNullOrWhiteSpace(request.Title))
            return ValidationProblem();

        return Ok();
    }

    [HttpPost("{id}/publish")]
    public IActionResult Publish(string id, [FromBody] PublishContentRequest request, ContentEntity entity)
    {
        if (!_auth.IsAuthenticated(User.Identity?.Name))
            return Unauthorized();

        if (string.IsNullOrWhiteSpace(request.Title))
            return ValidationProblem();

        if (entity.OwnerId != User.Identity?.Name)
            return Forbid();

        if (entity.Status == ContentStatus.Published)
            return Conflict("Already published");

        entity.Status = ContentStatus.Published;
        return Ok();
    }
}
