using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace DocsF99.Api.Catalog;

public static class PublishCatalogEndpoint
{
    public static void Map(IEndpointRouteBuilder routes)
    {
        routes.MapPost("/api/catalog/{id}/publish", Handle).RequireAuthorization();
    }

    public static IResult Handle(string id, OrderWriteResult result)
    {
        // Same MissingCategory pattern on a different endpoint/file — must remain distinct.
        if (result is OrderWriteResult.MissingCategory)
            return Results.BadRequest("missing category");

        return Results.Ok();
    }
}

public abstract record OrderWriteResult
{
    public sealed record MissingCategory : OrderWriteResult;
    public sealed record Ok : OrderWriteResult;
}
