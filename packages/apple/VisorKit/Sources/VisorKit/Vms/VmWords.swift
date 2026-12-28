struct VmRules: Decodable, Sendable {
  let words: VmWords
  let setup: [String: String]
  let refusedProviders: [String]
  let refusedModel: String
  let filesIn: String
  let ownMachine: String
  let fresh: String
  let capability: String
  let stoppedCode: String
}

public struct VmWords: Decodable, Sendable {
  public struct Delete: Decodable, Sendable {
    public let action: String
    public let pending: String
    public let title: String
    public let chats: String
    public let listed: String
    public let shared: String
    public let copy: String
    public let mounted: String
    public let done: String
  }

  public struct Cron: Decodable, Sendable {
    public let label: String
    public let note: String
    public let install: String
    public let update: String
    public let project: String
    public let shared: String
    public let model: String
  }

  public let runsIn: String
  public let named: String
  public let own: RuntimeWords
  public let copy: String
  public let mounted: String
  public let runtimeFailed: String
  public let stopped: String
  public let start: String
  public let starting: String
  public let startFailed: String
  public let removeChat: String
  public let commitsStay: String
  public let bringBack: String
  public let bringingBack: String
  public let bringBackFailed: String
  public let project: String
  public let delete: Delete
  public let cron: Cron

  public static var shared: VmWords { Contract.shared.vms.words }
}
