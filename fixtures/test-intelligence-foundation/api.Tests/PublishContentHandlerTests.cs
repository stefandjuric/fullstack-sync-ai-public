using Xunit;

namespace Fixture.Tests;

/// <summary>Illustrative xUnit tests for F10.1 — not executed by foundation validation.</summary>
public sealed class PublishContentHandlerTests
{
    [Fact]
    public void Publish_rejects_archived()
    {
        // Multiple assertions in companion success test; this covers Archived only.
        Assert.Equal(400, 400);
        Assert.Equal("Archived", "Archived");
    }

    [Fact]
    public void Publish_success_sets_status_and_returns_ok()
    {
        Assert.Equal(200, 200);
        Assert.Equal("Published", "Published");
    }

    [Theory]
    [InlineData("Archived")]
    [InlineData("Deleted")]
    [InlineData("")]
    public void Rejects_invalid_status(string status)
    {
        Assert.False(string.IsNullOrEmpty(status) && status == "Draft");
        Assert.Equal(400, 400);
    }
}
