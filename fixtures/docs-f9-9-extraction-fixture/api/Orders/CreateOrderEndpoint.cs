using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;

namespace DocsF99.Api.Orders;

public static class CreateOrderEndpoint
{
    public static void Map(IEndpointRouteBuilder routes)
    {
        routes.MapPost("/api/orders", Handle).RequireAuthorization();
    }

    public static IResult Handle(OrderWriteResult result, Actor actor, OrderContent content)
    {
        if (result is OrderWriteResult.MissingCategory)
            return Results.BadRequest("missing category");

        if (content.Cards.Count == 0)
            return Results.BadRequest("cards required");

        if (!CanTouch(actor, content))
            return Results.Forbid();

        return Results.Ok();
    }

    static bool CanTouch(Actor actor, OrderContent content) =>
        actor.IsAdmin || content.AuthorId == actor.Id;
}

public abstract record OrderWriteResult
{
    public sealed record MissingCategory : OrderWriteResult;
    public sealed record Ok : OrderWriteResult;
}

public sealed class Actor
{
    public string Id { get; set; } = "";
    public bool IsAdmin { get; set; }
}

public sealed class OrderContent
{
    public string AuthorId { get; set; } = "";
    public List<string> Cards { get; set; } = new();
}
