import Foundation

public enum MentionHandle {
  public static func token(_ name: String) -> String { "@" + of(name) }

  public static func of(_ name: String) -> String {
    var handle = ""
    var joining = false

    for scalar in name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().unicodeScalars {
      if kept(scalar) {
        handle.unicodeScalars.append(scalar)
        joining = false
      } else if !joining {
        handle.append("-")
        joining = true
      }
    }

    return handle.trimmingCharacters(in: CharacterSet(charactersIn: "-"))
  }

  private static func kept(_ scalar: Unicode.Scalar) -> Bool {
    switch scalar.properties.generalCategory {
    case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber,
      .letterNumber, .otherNumber:
      true
    default: ".-_".unicodeScalars.contains(scalar)
    }
  }
}
