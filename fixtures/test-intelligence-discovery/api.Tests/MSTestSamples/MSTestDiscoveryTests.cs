using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Fixture.Discovery.MSTestTests;

[TestClass]
public sealed class MSTestDiscoveryTests
{
    [TestMethod]
    public void Simple_method()
    {
        Assert.AreEqual(1, 1);
        Assert.IsNotNull("x");
    }

    [DataTestMethod]
    [DataRow("a")]
    [DataRow("b")]
    public void DataRow_cases(string value)
    {
        Assert.IsFalse(string.IsNullOrEmpty(value));
    }
}
