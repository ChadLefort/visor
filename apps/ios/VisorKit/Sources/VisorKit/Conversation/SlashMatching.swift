import Foundation

public enum SlashMatching {
  public static func matching<Command>(
    _ text: String, in commands: [Command], name: (Command) -> String, searchOnly: (Command) -> Bool
  ) -> [Command] {
    guard text.hasPrefix("/"), !text.contains(where: \.isWhitespace) else { return [] }

    let query = text.dropFirst().lowercased()
    let shown = commands.filter { query.isEmpty ? !searchOnly($0) : name($0).contains(query) }

    return shown.filter { name($0).hasPrefix(query) } + shown.filter { !name($0).hasPrefix(query) }
  }
}
