public struct VmRebuild: Sendable, Equatable {
  public struct Question: Sendable, Equatable {
    public let title: String
    public let lines: [String]
  }

  public let action: String
  public let pending: String
  public let failed: String
  public let question: Question?

  public init(of vm: Vm) {
    if vm.clone {
      action = "Update tools"
      pending = "Updating tools…"
      failed = "Couldn't update the tools in \(vm.label)"
      question = nil
    } else {
      action = "Rebuild"
      pending = "Rebuilding…"
      failed = "Couldn't rebuild \(vm.label)"
      question = Question(
        title: "Rebuild \(vm.label)?",
        lines: [
          "If the VM's image has changed, this deletes Docker's images, containers and volumes in it, and programs installed outside its home folder.",
          "The project's files and the VM's home folder stay.",
        ])
    }
  }
}
