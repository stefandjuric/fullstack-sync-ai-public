using System;
using System.Collections.Generic;
using Moq;
using Xunit;

namespace Fixture.Discovery.Tests;

public sealed class XunitDiscoveryTests
{
    [Fact]
    public void Fact_equality_and_boolean()
    {
        Assert.Equal(200, 200);
        Assert.True(true);
        Assert.False(false);
        Assert.NotNull("x");
    }

    [Fact]
    public void Fact_type_and_exception()
    {
        Assert.IsType<string>("hi");
        Assert.Throws<InvalidOperationException>(() => throw new InvalidOperationException());
    }

    [Theory]
    [InlineData("Archived")]
    [InlineData("Deleted")]
    public void Theory_with_inline_data(string status)
    {
        Assert.False(string.IsNullOrEmpty(status));
        Assert.Equal(400, 400);
    }

    [Theory]
    [MemberData(nameof(DynamicRows))]
    public void Theory_with_member_data(string value)
    {
        Assert.NotEmpty(value);
    }

    public static IEnumerable<object[]> DynamicRows()
    {
        yield return new object[] { "a" };
    }

    [Fact]
    public void Mock_verify_interaction()
    {
        var mock = new Mock<ISampleService>();
        mock.Setup(s => s.Run()).Returns(1);
        mock.Object.Run();
        mock.Verify(s => s.Run(), Times.Once);
    }
}

public interface ISampleService
{
    int Run();
}

public sealed class NestedContainer
{
    public sealed class NestedXunitTests
    {
        [Fact]
        public void Nested_class_fact()
        {
            Assert.Empty(Array.Empty<int>());
            Assert.Single(new[] { 1 });
        }
    }
}
