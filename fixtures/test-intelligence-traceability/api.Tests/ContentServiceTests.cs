using Xunit;
using Fixture.Api.Services;

public class ContentServiceTests
{
    [Fact]
    public void CanPublish_Draft_ReturnsTrue()
    {
        var sut = new ContentService();
        Assert.True(sut.CanPublish("Draft"));
    }

    [Fact]
    public void Persist_Mock_IsNotPersistenceProof()
    {
        var repo = new MockRepo();
        repo.Save("c1");
        Assert.True(repo.Called);
    }

    private sealed class MockRepo
    {
        public bool Called { get; private set; }
        public void Save(string id) => Called = true;
    }
}
