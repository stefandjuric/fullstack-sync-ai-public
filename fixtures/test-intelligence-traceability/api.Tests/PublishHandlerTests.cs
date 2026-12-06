using Xunit;
using Fixture.Api.Handlers;

public class PublishHandlerTests
{
    [Fact]
    public void Handle_Archived_Returns400()
    {
        var sut = new PublishContentHandler();
        dynamic result = sut.Handle("Archived");
        Assert.Equal(400, (int)result.StatusCode);
    }

    [Fact]
    public void Handle_Draft_Returns200AndPublished()
    {
        var sut = new PublishContentHandler();
        dynamic result = sut.Handle("Draft");
        Assert.Equal(200, (int)result.StatusCode);
        Assert.Equal("Published", (string)result.ContentStatus);
    }
}
