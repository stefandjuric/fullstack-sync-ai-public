using QuantityLib;
using Xunit;

namespace QuantityLib.Tests;

public class QuantityGeneratedTests
{
    [Fact]
    public void AcceptsMinimumQuantityEqualToOne()
    {
        Assert.True(QuantityRules.IsValidQuantity(1));
    }
}
