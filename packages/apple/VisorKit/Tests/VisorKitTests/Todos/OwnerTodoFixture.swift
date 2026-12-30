@testable import VisorKit

func ownerTodo(title: String = "Ship it", revision: Int = 1, _ fields: String) throws -> OwnerTodo {
  try decoded(
    """
    {"id":"t1","title":"\(title)","notes":"","revision":\(revision),"createdAt":"2026-11-01T00:00:00Z",
    "updatedAt":"2026-11-01T00:00:00Z"\(fields)}
    """)
}
