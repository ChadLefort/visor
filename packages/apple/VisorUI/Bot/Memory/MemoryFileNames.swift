import VisorKit

extension MemoryFiles.File {
  var title: String {
    switch self {
    case .soul: "Persona"
    case .memory: "Memory"
    case .user: "About you"
    }
  }

  var fileName: String {
    switch self {
    case .soul: "SOUL.md"
    case .memory: "MEMORY.md"
    case .user: "USER.md"
    }
  }

  var placeholder: String {
    switch self {
    case .soul: "How Visor talks, what it cares about, and how it treats you."
    case .memory: "What Visor has learned, one entry per paragraph."
    case .user: "What Visor knows about you, one entry per paragraph."
    }
  }
}
