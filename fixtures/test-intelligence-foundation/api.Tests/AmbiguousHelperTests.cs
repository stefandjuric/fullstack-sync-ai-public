using Xunit;

namespace Fixture.Tests;

public sealed class AmbiguousHelperTests
{
    [Fact]
    public void Invokes_shared_helper()
    {
        // Ambiguous: could target HelperA or HelperB — foundation keeps AMBIGUOUS associations.
        Assert.True(true);
    }
}
