using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace SampleApi;

public record CreateOrderRequest(
    [property: Required] string CustomerId,
    [property: Range(1, 1000)] int Quantity,
    [property: JsonPropertyName("sku")] string Sku);

public record OrderResponse(string Id, string Status);

public class CreateOrderValidator : AbstractValidator<CreateOrderRequest>
{
    public CreateOrderValidator()
    {
        RuleFor(x => x.CustomerId).NotEmpty();
        RuleFor(x => x.Quantity).GreaterThan(0);
    }
}

public interface IOrderService
{
    Task<OrderResponse> CreateAsync(CreateOrderRequest request);
}

public sealed class OrderService : IOrderService
{
    private readonly AppDbContext _db;

    public OrderService(AppDbContext db) => _db = db;

    public async Task<OrderResponse> CreateAsync(CreateOrderRequest request)
    {
        if (string.IsNullOrWhiteSpace(request.CustomerId))
            throw new InvalidOperationException("Customer required");

        if (request.Quantity <= 0)
            return new OrderResponse("none", "rejected");

        var entity = new OrderEntity { CustomerId = request.CustomerId, Quantity = request.Quantity, Sku = request.Sku };
        _db.Orders.Add(entity);
        await _db.SaveChangesAsync();
        return new OrderResponse(entity.Id.ToString(), "created");
    }
}

[ApiController]
[Route("api/orders")]
[Authorize(Roles = "Admin,Editor")]
public sealed class OrdersController : ControllerBase
{
    private readonly IOrderService _orders;

    public OrdersController(IOrderService orders) => _orders = orders;

    [HttpGet("{id:guid}")]
    [AllowAnonymous]
    public ActionResult<OrderResponse> Get(Guid id) => Ok(new OrderResponse(id.ToString(), "ok"));

    [HttpPost]
    public async Task<ActionResult<OrderResponse>> Create([FromBody] CreateOrderRequest request)
        => Ok(await _orders.CreateAsync(request));

    [HttpDelete("{id}")]
    [Authorize(Policy = "CanDeleteOrders")]
    public IActionResult Delete(string id) => NoContent();
}

public static class OrderEndpoints
{
    public static void MapOrderEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/v2/orders");
        group.MapGet("/{id}", (string id) => TypedResults.Ok(new OrderResponse(id, "ok")));
        group.MapPost("/", (CreateOrderRequest body) => TypedResults.Ok(new OrderResponse("1", "created")))
            .RequireAuthorization("CanCreateOrders");
    }
}

public sealed class OrderEntity
{
    [Key]
    public Guid Id { get; set; }
    public string CustomerId { get; set; } = "";
    public int Quantity { get; set; }
    public string Sku { get; set; } = "";
}

public sealed class AppDbContext : DbContext
{
    public DbSet<OrderEntity> Orders => Set<OrderEntity>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<OrderEntity>().HasKey(x => x.Id);
    }
}

public static class ServiceRegistration
{
    public static IServiceCollection AddSampleServices(this IServiceCollection services)
    {
        services.AddScoped<IOrderService, OrderService>();
        services.AddSingleton<CreateOrderValidator>();
        return services;
    }
}
