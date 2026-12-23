import VisorKit

struct EntryEdit: Identifiable {
  let entry: String?

  var id: String { entry ?? "" }
}
