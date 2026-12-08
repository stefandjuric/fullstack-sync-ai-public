using System.ComponentModel.DataAnnotations;
using DocsFeatureDiscovery.Api.Shared;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DocsFeatureDiscovery.Api.Billing;

public record CreateOrderRequest(
    [property: Required] string Sku,
    [property: Range(1, 100)] int Quantity,
    NoteDto? Meta);

[ApiController]
[Route("api/billing/orders")]
[Authorize]
public sealed class OrdersController : ControllerBase
{
    private readonly AuthService _auth;

    public OrdersController(AuthService auth) => _auth = auth;

    [HttpPost]
    public IActionResult Create([FromBody] CreateOrderRequest request)
    {
        if (!_auth.IsAuthenticated(User.Identity?.Name))
            return Unauthorized();

        if (string.IsNullOrWhiteSpace(request.Sku))
            return ValidationProblem();

        if (request.Quantity <= 0)
            return BadRequest("quantity");

        return Ok();
    }
}
