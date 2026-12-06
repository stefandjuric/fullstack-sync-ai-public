namespace Fixture.Api.Validation;

public static class TitleValidator
{
    public static bool IsValid(string title) => title.Trim().Length >= 3;
}
