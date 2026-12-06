namespace Fixture.Admin;

/// <summary>
/// Synthetic handler for F10.1 foundation fixture. Not executed by F10.1.
/// Observed behavior: Archived content is rejected.
/// Approved requirement (separate): Only Draft may be published (includes Published rejection).
/// </summary>
public sealed class PublishContentHandler
{
    public object Handle(string status)
    {
        if (status == "Archived")
        {
            return Results.BadRequest("Archived content cannot be published");
        }

        // Incomplete relative to approved Draft-only rule (Published path omitted on purpose).
        return Results.Ok();
    }
}

file static class Results
{
    public static object BadRequest(string message) => new { status = 400, message };
    public static object Ok() => new { status = 200 };
}
