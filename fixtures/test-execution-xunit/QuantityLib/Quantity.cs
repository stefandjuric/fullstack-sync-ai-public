namespace QuantityLib;

public static class QuantityRules
{
    /// <summary>Minimum accepted quantity equals 1 (inclusive).</summary>
    public static bool IsValidQuantity(int quantity) => quantity >= 1;

    public static bool CanEditOrder(string state) => state == "draft";
}
