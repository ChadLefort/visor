struct VmRules: Decodable, Sendable {
  struct Limits: Decodable, Sendable {
    let usual: Double
    let rebuild: Double
    let remove: Double
  }

  let words: VmWords
  let limitsMs: Limits
  let setup: [String: String]
  let refusedProviders: [String]
  let refusedModel: String
  let refusedPackageModel: String
  let filesIn: String
  let ownMachine: String
  let fresh: String
  let capability: String
  let stoppedCode: String
}

public struct VmWords: Decodable, Sendable {
  struct Work: Decodable, Sendable {
    let action: String
    let pending: String
    let failed: String
  }

  struct Rebuild: Decodable, Sendable {
    let action: String
    let pending: String
    let failed: String
    let title: String
    let goes: String
    let stays: String
  }

  public struct Ask: Decodable, Sendable {
    public let title: String
    public let filesTitle: String
    public let host: String
    public let start: String
  }

  public struct Files: Decodable, Sendable {
    public let title: String
    public let note: String
    public let production: String
    public let none: String
    public let more: String
  }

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

  public struct Blocked: Decodable, Sendable {
    public let host: String
    public let note: String
    public let allow: String
    public let allowing: String
    public let allowLabel: String
    public let failed: String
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
  public let copy: String
  public let mounted: String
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
  public let council: String
  public let ask: Ask
  public let files: Files
  public let blocked: Blocked
  let updateTools: Work
  let rebuild: Rebuild
  public let delete: Delete
  public let cron: Cron

  public static var shared: VmWords { Contract.shared.vms.words }
}
