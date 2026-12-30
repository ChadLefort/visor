import Foundation
import OSLog
import SwiftUI
import VisorKit

extension AppModel {
  var wentSomewhere: Bool {
    #if os(iOS)
      if panes.justRestored { return false }
    #endif

    return paths.values.contains { !$0.isEmpty }
  }

  func switchTo(_ instance: LinkMember) async {
    do {
      try await openInstance(instance)
    } catch is CancellationError {
      return
    } catch {
      failure = LinkedGroup.problem(error, instance: instance)
    }
  }

  func openInstance(_ instance: LinkMember) async throws {
    sidebarOpen = false

    if instance.url == viewing?.url || (instance.url == group.link?.selfURL && ownVisor == nil) {
      switchGeneration += 1
      switchingTo = nil

      return
    }

    if instance.url == ownURL { return switchHome() }

    switchGeneration += 1
    let generation = switchGeneration

    switchingTo = instance
    defer { if switchGeneration == generation { switchingTo = nil } }

    let linked = try await linkedClient(instance)

    guard switchGeneration == generation else { return }

    if ownVisor == nil {
      ownVisor = client
      ownURL = group.link?.selfURL
      homeName = group.link?.members.first { $0.url == group.link?.selfURL }?.name
    }

    let outgoing = client?.server.origin

    viewing = instance
    UserDefaults.standard.set(instance.url, forKey: Self.shownInstanceKey)
    Self.log.notice(
      "Switched Visor to \(instance.name, privacy: .public) (\(linked.server.origin.absoluteString, privacy: .public))")
    transitionNavigation(from: outgoing, to: linked.server.origin)
    withAnimation(.snappy) { show(linked) }
  }

  func switchHome() {
    switchGeneration += 1
    switchingTo = nil

    guard let ownVisor else { return }

    let outgoing = client?.server.origin

    viewing = nil
    UserDefaults.standard.removeObject(forKey: Self.shownInstanceKey)
    Self.log.notice(
      "Switched Visor back to \(self.homeName ?? "home", privacy: .public) (\(ownVisor.server.origin.absoluteString, privacy: .public))"
    )
    self.ownVisor = nil
    ownURL = nil
    transitionNavigation(from: outgoing, to: ownVisor.server.origin)
    withAnimation(.snappy) { show(ownVisor) }
  }

  private func transitionNavigation(from outgoing: URL?, to incoming: URL) {
    pullComment = nil

    #if os(iOS)
      panes.switchVisor(from: outgoing, to: incoming)
    #else
      let inSettings = path.last == .settings

      if let outgoing {
        var trimmed = paths

        if inSettings { trimmed[shownTab]?.removeLast() }
        savedNavigation[outgoing] = Navigation(tab: shownTab, paths: trimmed)
      }

      switchVisor(savedNavigation[incoming] ?? Navigation())

      if inSettings { show(shownTab.path + path + [.settings]) }
    #endif
  }

  func linkedClient(_ instance: LinkMember) async throws -> VisorClient {
    if let ownVisor, instance.url == ownURL { return ownVisor }

    if let client, instance.url == viewing?.url { return client }

    guard let home = homeClient else { throw NotSignedIn() }

    #if DEBUG
      if let linked = DemoMode.linkedClient {
        group.keep(linked, for: instance)

        return linked
      }
    #endif

    return try await group.session(on: instance, through: home)
  }

  func forgetLinked(_ instance: LinkMember) { group.forget(instance) }

  func openNeed(_ row: NeedRow) {
    if row.conversation == nil, let instance = row.instance, row.linkedKey == nil, let routes = row.link?.routes {
      return openThere(routes, on: instance)
    }

    if row.conversation == nil, let instance = row.instance, let key = row.linkedKey {
      seen.open(row, in: queries) { [self] in try await linkedClient(instance) }

      return openConversation(key, on: instance, in: navigation)
    }

    if let key = row.conversation { seen.open(key, in: queries) }

    path += row.link?.routes ?? []
  }

  private func openConversation(_ key: String, on instance: LinkMember, in navigation: Navigation) {
    guard let page = page(ofConversation: key, on: instance) else {
      switchHome()
      show([.conversation(key)])

      return
    }

    push(page, in: navigation)
  }

  func page(ofConversation key: String, on instance: LinkMember) -> Route? {
    if ownVisor != nil, instance.url == ownURL { return nil }

    return .linked(key, group.link?.members.first { $0.url == instance.url } ?? instance)
  }

  func openLinkedConversation(_ key: String, at address: String, in navigation: Navigation) async {
    guard let url = URL(string: address), let instance = await relayedMember(for: url) else { return }

    openConversation(key, on: instance, in: navigation)
  }

  func openLink(_ url: URL, from instance: LinkMember?) -> OpenURLAction.Result {
    guard let instance, url.scheme == nil, let link = DeepLink.fromPath(url.path(percentEncoded: true)) else {
      return openLink(url)
    }

    if case .chat(let key) = link {
      openConversation(key, on: instance, in: navigation)
    } else if let routes = link.routes {
      openThere(routes, on: instance)
    } else {
      open(link)
    }

    return .handled
  }

  func runsClient(at address: String?) async throws -> VisorClient {
    guard let address else { return try ownClient() }

    guard let url = URL(string: address), let instance = await relayedMember(for: url) else { throw NotLinked() }

    return try await linkedClient(instance)
  }

  func openThere(_ routes: [Route], on instance: LinkMember) {
    if ownVisor != nil, instance.url == ownURL {
      switchHome()
      showOverSettings(routes)

      return
    }

    if viewing?.url == instance.url {
      show(routes)

      return
    }

    Task {
      await switchTo(instance)

      if viewing?.url == instance.url { showOverSettings(routes) }
    }
  }

  private func showOverSettings(_ routes: [Route]) {
    if path.last == .settings { path.removeLast() }

    show(routes)
  }

  func openLinked(_ item: LinkedItem, on instance: LinkMember) { path.append(route(to: item, on: instance)) }

  func route(to item: LinkedItem, on instance: LinkMember) -> Route {
    guard let waiting = item.remoteWaiting, let address = URL(string: waiting.instance.url),
      let there = group.link?.member(at: address), there.url != group.link?.selfURL
    else { return .linked(item.key, instance) }

    return .linked(waiting.chat.key, there)
  }

  func relayedMember(for link: URL) async -> LinkMember? {
    if group.link == nil { await group.load() }

    return group.link?.member(at: link)
  }

  func paneVisor(_ instance: LinkMember) -> LinkMember? {
    viewing?.url == instance.url || (viewing == nil && instance.url == group.link?.selfURL) ? nil : instance
  }

  func openRelayed(_ link: URL) async -> Bool {
    let navigation = navigation

    guard let instance = await relayedMember(for: link) else { return false }

    switch DeepLink.fromPath(link.path(percentEncoded: true)) {
    case .chat(let key):
      if let there = paneVisor(instance) {
        push(.linked(key, there), in: navigation)
      } else {
        push(.conversation(key), in: navigation)
      }
    case .rex(let session, let block):
      push(.rexTerminal(session: session, block: block, on: paneVisor(instance)), in: navigation)
    default:
      return false
    }

    return true
  }
}
