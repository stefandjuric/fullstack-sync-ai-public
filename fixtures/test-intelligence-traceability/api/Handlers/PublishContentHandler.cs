namespace Fixture.Api.Handlers;

public sealed class PublishContentHandler
{
    public object Handle(string status)
    {
        if (status == "Archived") return new { StatusCode = 400 };
        if (status != "Draft") return new { StatusCode = 403 };
        return new { StatusCode = 200, ContentStatus = "Published" };
    }
}
