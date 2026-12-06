using NUnit.Framework;

namespace Fixture.Discovery.NUnitTests;

public sealed class NUnitDiscoveryTests
{
    [Test]
    public void Simple_test()
    {
        Assert.AreEqual(1, 1);
        Assert.IsTrue(true);
    }

    [TestCase(1)]
    [TestCase(2)]
    public void TestCase_rows(int value)
    {
        Assert.Greater(value, 0);
    }
}
