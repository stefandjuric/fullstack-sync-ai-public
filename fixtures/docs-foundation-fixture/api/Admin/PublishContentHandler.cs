using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;

namespace DocsFixture.Api.Admin;

[Authorize(Roles = "Admin")]
public sealed class PublishContentHandler
{
    public async Task<IResult> Handle(PublishContentRequest request, ContentEntity entity)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
            return Results.ValidationProblem(new Dictionary<string, string[]>());

        if (entity.Status == ContentStatus.Published)
            return Results.Conflict("Already published");

        entity.Status = ContentStatus.Published;
        await Task.CompletedTask;
        return Results.Ok();
    }
}

public sealed record PublishContentRequest(string Title);
public sealed class ContentEntity { public ContentStatus Status { get; set; } }
public enum ContentStatus { Draft, Published }
