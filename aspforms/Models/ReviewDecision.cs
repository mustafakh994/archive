namespace FormsManagementApi.Models;

/// <summary>Outcome of a review task once finished (null until reviewed).</summary>
public enum ReviewDecision
{
    Approved = 0,
    Rejected = 1,
    RequestChanges = 2,
}
