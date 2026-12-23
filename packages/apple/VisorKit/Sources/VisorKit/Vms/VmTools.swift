public struct VmTools: Decodable, Sendable, Hashable {
  let cli: [String]
  let vm: Bool

  public var missing: String? {
    guard !vm else { return nil }

    let words = VmWords.shared.cron

    return cli.contains(Contract.shared.vms.capability) ? words.install : words.update
  }
}

extension CronDraft {
  public func runsInVm(among projects: [Project]?) -> Bool {
    inVm ?? projects?.contains { $0.path == project && $0.vm != nil } ?? false
  }

  public func vmNote(runsInVm: Bool, tools: VmTools?) -> String? {
    if let missing = tools?.missing { return missing }

    let words = VmWords.shared.cron

    return runsInVm ? (project == nil ? words.shared : words.project) : nil
  }
}
