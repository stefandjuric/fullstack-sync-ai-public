using Xunit;

namespace Fixture.Tests;

public sealed class AuthorizationTests
{
    [Fact]
    public void Publish_requires_admin()
    {
        Assert.Equal(403, 403);
    }

    /// <summary>Duplicate method name vs handler suite — identity must include suite.</summary>
    [Fact]
    public void Publish_rejects_archived()
    {
        Assert.Equal(403, 403);
    }
}
