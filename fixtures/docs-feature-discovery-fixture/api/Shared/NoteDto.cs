using System.ComponentModel.DataAnnotations;

namespace DocsFeatureDiscovery.Api.Shared;

/// <summary>
/// Shared DTO used by unrelated endpoints — must not merge features.
/// </summary>
public record NoteDto([property: Required] string Note);
