import Foundation

struct PlaceholderRules: Decodable, Sendable {
  struct Lines: Decodable, Sendable {
    let everyday: [String]
    let mascot: [String]
  }

  let newChat: Lines
  let newChatAt: GreetingRules.TimeOfDay<String>
  let newProjectChat: Lines
  let reply: Lines
}

public enum ComposerPlaceholder {
  public static func newChat(
    hour: Int = Calendar.current.component(.hour, from: .now), project: String? = nil,
    roll: Double = .random(in: 0..<1)
  ) -> String {
    let rules = Contract.shared.placeholders

    if let project { return line(rules.newProjectChat, roll: roll).replacing("{project}", with: project) }

    return line(
      rules.newChat, also: rules.newChatAt.at(hour, Contract.shared.greetings.hours), roll: roll)
  }

  public static func reply(roll: Double = .random(in: 0..<1)) -> String {
    line(Contract.shared.placeholders.reply, roll: roll)
  }

  private static func line(_ lines: PlaceholderRules.Lines, also: [String] = [], roll: Double) -> String {
    let clamped = Greeting.clamp(roll)
    let gate = Contract.shared.greetings.thresholds.mascot
    let picked =
      clamped < gate
      ? Greeting.pick(lines.everyday + also, fraction: clamped / gate)
      : Greeting.pick(lines.mascot, fraction: (clamped - gate) / (1 - gate))

    return picked ?? ""
  }
}
