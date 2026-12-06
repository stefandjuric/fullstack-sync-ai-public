using DocsFeatureDiscovery.Api.Shared;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace DocsFeatureDiscovery.Api.Admin;

/// <summary>Backend-only export capability — no frontend consumer in fixture.</summary>
[ApiController]
[Route("api/admin/reports")]
[Authorize(Roles = "Admin")]
public sealed class ReportsController : ControllerBase
{
    private readonly AuthService _auth;

    public ReportsController(AuthService auth) => _auth = auth;

    [HttpGet("export")]
    public IActionResult Export()
    {
        if (!_auth.IsAuthenticated(User.Identity?.Name))
            return Unauthorized();

        return Ok();
    }
}
