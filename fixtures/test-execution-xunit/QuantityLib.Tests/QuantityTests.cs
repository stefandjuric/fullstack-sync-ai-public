using QuantityLib;
using Xunit;

namespace QuantityLib.Tests;

public class QuantityTests
{
    [Fact]
    public void AcceptsTypicalValidQuantity()
    {
        // Intentionally weak: misses inclusive boundary quantity == 1
        Assert.True(QuantityRules.IsValidQuantity(2));
    }

    [Fact]
    public void RejectsZero()
    {
        Assert.False(QuantityRules.IsValidQuantity(0));
    }
}
