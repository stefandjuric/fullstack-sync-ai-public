namespace Fixture.Api.Shared;

/** Shared infrastructure — must not merge create and publish features. */
public static class AuthService
{
    public static bool IsAuthenticated(string? token) => !string.IsNullOrWhiteSpace(token);
}
