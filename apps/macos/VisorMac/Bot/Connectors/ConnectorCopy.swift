import Foundation
import VisorKit

extension Connector {
  var mark: String {
    switch self {
    case .beszel: "Brand-Beszel"
    case .discord: "Brand-Discord"
    case .google: "Brand-Google"
    case .homeAssistant: "Brand-HomeAssistant"
    case .immich: "Brand-Immich"
    case .vault: "Brand-Vaultwarden"
    }
  }

  var keepsAddress: Bool { self == .discord || self == .homeAssistant }

  func disconnects(_ saved: Settings) -> Bool {
    switch self {
    case .beszel, .immich, .vault: saved.values["url"]?.string != nil
    case .discord, .homeAssistant: saved.values["tokenSet"]?.bool == true
    case .google: saved.values["credentialsSet"]?.bool == true
    }
  }

  func facts(_ saved: Settings) -> [String] {
    switch self {
    case .beszel:
      let systems = saved.values["status"]?["systems"]?.integer
      let expires = saved.values["expiresAt"]?.string.flatMap(ISO8601.date)

      return [
        systems.map { "\($0) \($0 == 1 ? "system" : "systems")" },
        expires.map { "Token good until \($0.formatted(date: .abbreviated, time: .omitted))" },
      ].compactMap { $0 }
    case .discord:
      return disconnects(saved)
        ? [
          "Answers only the bot's owner",
          saved.values["homeChannel"]?.string == nil ? "No home channel" : "Crons post to the home channel",
        ] : []
    case .homeAssistant:
      guard disconnects(saved) else { return [] }

      return [
        saved.values["status"]?["version"]?.string.map { "Home Assistant \($0)" },
        saved.values["voiceKeySet"]?.bool == true ? "Voice is on" : "Voice is off",
      ].compactMap { $0 }
    case .google, .immich, .vault: return saved.facts
    }
  }
}
