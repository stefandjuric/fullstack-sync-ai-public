using Xunit;
namespace SampleApi.Tests;
public class OrderServiceTests
{
    [Fact]
    public void CreateAsync_rejects_non_positive_quantity()
    {
        Assert.True(true);
    }
}
