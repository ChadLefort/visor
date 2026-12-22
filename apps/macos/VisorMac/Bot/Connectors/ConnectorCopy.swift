import SwiftUI
import VisorKit

extension Connector {
  struct FieldCopy {
    let title: String
    var prompt = ""
    let note: LocalizedStringKey
  }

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

  var about: String {
    switch self {
    case .beszel:
      "Visor reads your servers' systems, stats and containers from Beszel every minute for Servers, the wall frame and Needs you. The token stays on Visor's server."
    case .discord:
      "DM Visor, or mention it in a server channel to start a thread. It answers only you, the bot's owner on Discord. Each DM or thread is a chat you can open here too, and /new in a DM starts a fresh one."
    case .google:
      "The agent's own Google account: Visor reads and sends its email, keeps its calendar and works in its Drive, in chats without a project."
    case .homeAssistant: "Visor can see and control your home in chats without a project, on Discord and in crons."
    case .immich:
      "A wall frame paired with Visor shows photos from an Immich album. Choose the album in Settings, Frame."
    case .vault:
      "Visor signs in to sites with the agent's own Vaultwarden account in chats without a project. It fills passwords into the page without ever seeing them, and saves new logins it makes."
    }
  }

  func copy(_ field: Field) -> FieldCopy {
    switch (self, field.key) {
    case (.vault, "url"):
      FieldCopy(
        title: "Address", prompt: "https://vault.example.com", note: "Where the Vaultwarden web vault opens.")
    case (_, "url"):
      FieldCopy(title: "Address", prompt: addressPrompt, note: "Where \(name) opens in your browser.")
    case (.beszel, _):
      FieldCopy(
        title: "API token",
        note:
          "Make one in Beszel's PocketBase admin, at /\\_/ on the hub: open Users, a read-only user who can see every system you want here, and choose Impersonate with a long duration. It stops working when it expires or the user's password changes."
      )
    case (.discord, "token"):
      FieldCopy(
        title: "Bot token",
        note:
          "From the Bot tab in the Discord developer portal. Visor keeps it in its database and never shows it again."
      )
    case (.discord, _):
      FieldCopy(
        title: "Home channel (optional)",
        note: "Where crons post their replies. Right-click a channel or DM and choose Copy Channel ID.")
    case (.google, _):
      FieldCopy(
        title: "Login", prompt: #"{"type": "authorized_user", …}"#,
        note:
          "On any computer with gws, sign in as the agent with `gws auth login -s gmail,calendar,drive`, then paste what `gws auth export --unmasked` prints. Visor keeps it in its database and never shows it again."
      )
    case (.homeAssistant, _):
      FieldCopy(
        title: "Access token",
        note:
          "Make a long-lived access token at the bottom of the Security tab of your Home Assistant profile. Visor keeps it in its database and never shows it again."
      )
    case (.immich, _):
      FieldCopy(
        title: "API key",
        note:
          "Make one in Immich under Account settings, API keys, with the album.read, asset.read and asset.view permissions, and face.read so cropped photos keep the people in them. Visor keeps it in its database and never shows it again."
      )
    case (.vault, "clientId"):
      FieldCopy(
        title: "Client ID", prompt: "user.…",
        note: "From the agent account's Account settings, Security, Keys, View API key.")
    case (.vault, "clientSecret"):
      FieldCopy(
        title: "Client secret",
        note: "Shown beside the client ID. Visor keeps it in its database and never shows it again.")
    case (.vault, "password"):
      FieldCopy(
        title: "Master password",
        note: "The agent account's, so Visor can unlock the vault on its own, in crons and on Discord too.")
    case (.vault, _):
      FieldCopy(
        title: "Shared collection", prompt: "Optional",
        note: "The collection you share with the agent. Logins it makes go there, so you see them too.")
    }
  }

  private var addressPrompt: String {
    switch self {
    case .beszel: "https://beszel.example.com"
    case .homeAssistant: "http://homeassistant.local:8123"
    case .immich: "http://immich.local:2283"
    case .discord, .google, .vault: ""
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
      let systems = saved.values["status"]?["systems"]?.number.map(Int.init)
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
