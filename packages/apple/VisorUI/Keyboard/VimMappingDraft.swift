import VisorKit

struct VimMappingDraft {
  var mapping = VimMapping(mode: .normal, from: "", to: "") {
    didSet { if mapping != oldValue { clearFeedback() } }
  }
  private(set) var problem: String?
  private(set) var warned: String?

  mutating func add(to model: KeyBindingsModel, app: AppModel) -> Bool {
    let outcome = model.add(mapping, seen: warned, app: app)

    clearFeedback()

    switch outcome {
    case .refused(let message): problem = message
    case .takesOver(let warning): warned = warning
    case .added: return true
    }

    return false
  }

  private mutating func clearFeedback() {
    problem = nil
    warned = nil
  }
}
