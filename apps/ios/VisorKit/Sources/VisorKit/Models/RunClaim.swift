import CryptoKit
import Foundation

// oxlint-disable-next-line visor/comments
/// What a Live Activity's Stop or Approve acts on. A Live Activity reaches the phone as plain text
/// anyone holding its token could have sent through the relay, so a run's buttons act only when its
/// MAC holds under a key this phone keeps: its push key, which its own Visor signs with, or the key
/// the app signs the content it builds itself with. Mirrors `runMac` in
/// `apps/app/src/server/push/envelope.ts`, checked against `push-envelope.fixtures.json`.
public struct RunClaim: Sendable, Hashable {
  public let key: String
  public let stageId: String?
  public let stage: String
  public let title: String
  public let instance: RunsActivity.Run.Instance?
  public let mac: String

  public init(
    key: String, stageId: String?, stage: String, title: String, instance: RunsActivity.Run.Instance?, mac: String
  ) {
    self.key = key
    self.stageId = stageId
    self.stage = stage
    self.title = title
    self.instance = instance
    self.mac = mac
  }

  public func verified(under keys: [String]) throws -> RunClaim {
    guard holds(under: keys) else { throw UnsignedRun() }

    return self
  }

  public func holds(under keys: [String]) -> Bool {
    let fields = Self.fields(key: key, stageId: stageId, stage: stage, title: title, instance: instance)

    return keys.contains { Self.mac(fields, pushKey: $0) == mac }
  }

  static func fields(
    key: String, stageId: String?, stage: String, title: String, instance: RunsActivity.Run.Instance?
  ) -> [String] {
    [key, stageId ?? "", stage, title, instance?.url ?? "", instance?.name ?? ""]
  }

  static func mac(_ fields: [String], pushKey: String) -> String? {
    guard let secret = PushEnvelope.decoded(pushKey), secret.count == 32 else { return nil }

    let rules = NotificationButtons.server.runMac
    let derived = HKDF<SHA256>.deriveKey(
      inputKeyMaterial: SymmetricKey(data: secret), salt: Data(), info: Data(rules.info.utf8), outputByteCount: 32)
    var message = Data()

    for field in fields {
      let bytes = Data(field.utf8)

      withUnsafeBytes(of: UInt32(bytes.count).bigEndian) { message.append(contentsOf: $0) }
      message.append(bytes)
    }

    let code = Data(HMAC<SHA256>.authenticationCode(for: message, using: derived).prefix(rules.bytes))

    return code.base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
  }
}

public struct UnsignedRun: LocalizedError {
  public init() {}

  public var errorDescription: String? { "Open Visor to act on this run." }
}

extension RunsActivity.Run {
  public var claim: RunClaim? {
    mac.map { RunClaim(key: key, stageId: stageId, stage: stage, title: title, instance: instance, mac: $0) }
  }
}

extension RunsActivity {
  public enum Step: Equatable, Sendable {
    case show(RunsActivity)
    case end(RunsActivity)
  }

  // oxlint-disable-next-line visor/comments
  /// What the app shows next: runs it built from its own Visor's data, signed with `key`, or the end
  /// of what `previous` showed. A push may have written `previous`, so its runs keep the MACs they came with.
  public static func next(
    _ conversations: [Ticket], linked: [LinkedNow], previous: RunsActivity?, now: Date, signingWith key: String?
  ) -> Step {
    let built = of(conversations, linked: linked, previous: previous, now: now) { _ in now.timeIntervalSince1970 }

    guard let built else { return .end(ended(previous, conversations, linked: linked)) }

    return .show(key.map(built.signed(with:)) ?? built)
  }

  public func signed(with pushKey: String) -> RunsActivity {
    var signed = self

    signed.runs = runs.map { run in
      var run = run

      run.mac = RunClaim.mac(
        RunClaim.fields(
          key: run.key, stageId: run.stageId, stage: run.stage, title: run.title, instance: run.instance),
        pushKey: pushKey)

      return run
    }

    return signed
  }
}
