namespace Fixture.Api.Services;

public sealed class ContentService
{
    public bool CanPublish(string status) => status == "Draft";

    public void Persist(string id)
    {
        // Persistence side effect — tests must not treat mocks as persistence proof.
    }
}
