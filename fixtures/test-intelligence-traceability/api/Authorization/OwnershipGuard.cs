namespace Fixture.Api.Authorization;

public static class OwnershipGuard
{
    public static bool CanEdit(string actorId, string ownerId) => actorId == ownerId;
}
