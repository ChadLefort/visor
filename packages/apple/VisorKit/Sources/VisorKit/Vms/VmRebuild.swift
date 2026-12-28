public struct VmRebuild: Sendable, Equatable {
  public struct Question: Sendable, Equatable {
    public let title: String
    public let lines: [String]
  }

  public let action: String
  public let question: Question?

  public init(of vm: Vm) {
    let words = VmWords.shared

    if vm.clone {
      action = words.updateTools.action
      question = nil
    } else {
      action = words.rebuild.action
      question = Question(
        title: words.rebuild.title.replacing("{label}", with: vm.label),
        lines: [words.rebuild.goes, words.rebuild.stays])
    }
  }
}
