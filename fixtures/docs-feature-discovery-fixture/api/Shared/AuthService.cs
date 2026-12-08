namespace DocsFeatureDiscovery.Api.Shared;

public sealed class AuthService
{
    public bool IsAuthenticated(string? user) => !string.IsNullOrWhiteSpace(user);
}
