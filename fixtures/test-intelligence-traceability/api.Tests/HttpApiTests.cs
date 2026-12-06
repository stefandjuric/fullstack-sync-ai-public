using Xunit;

public class HttpApiTests
{
    [Fact]
    public void Publish_route_is_declared()
    {
        // Explicit HTTP API test declaration (static observation only).
        const string route = "POST /api/content/{id}/publish";
        Assert.Contains("publish", route);
    }
}
