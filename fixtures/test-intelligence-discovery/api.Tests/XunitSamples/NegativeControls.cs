using System;

namespace Fixture.Discovery.Tests;

/// <summary>Negative control: custom attributes/methods must not be treated as test frameworks.</summary>
public sealed class NegativeControls
{
    [NotATest]
    public void Custom_attribute_method()
    {
        CustomAssert.Equal(1, 1);
    }
}

[AttributeUsage(AttributeTargets.Method)]
public sealed class NotATestAttribute : Attribute
{
}

public static class CustomAssert
{
    public static void Equal(object a, object b)
    {
        _ = a;
        _ = b;
    }
}
