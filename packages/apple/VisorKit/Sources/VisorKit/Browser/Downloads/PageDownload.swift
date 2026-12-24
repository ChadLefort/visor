import Foundation

public struct PageDownload: Equatable, Identifiable, Sendable {
  public enum State: Equatable, Sendable {
    case asking(site: String)
    case running(Double?)
    case saved(URL)
    case failed(String)
  }

  public let id: UInt32
  public let name: DownloadName
  public var state: State

  public init(id: UInt32, name: DownloadName, state: State) {
    self.id = id
    self.name = name
    self.state = state
  }

  public var isOver: Bool {
    switch state {
    case .saved, .failed: true
    case .asking, .running: false
    }
  }

  public var line: String {
    switch state {
    case .asking(let site): "\(site) wants to save \(name.text)."
    case .running: "Saving \(name.text)"
    case .saved(let file): "Saved \(file.lastPathComponent) in Downloads."
    case .failed(let reason): "Couldn't save \(name.text). \(reason)"
    }
  }
}

// oxlint-disable-next-line visor/comments -- the numbers are Chromium's own cef_download_interrupt_reason_t
/// Why Chromium stopped a download, in words, by the numbers of its `cef_download_interrupt_reason_t`.
public enum DownloadFailure {
  public static let agentTab =
    "An agent uses this tab, and agents can't save files. Open the page in a tab of your own."

  public static func line(reason: Int32) -> String {
    switch reason {
    case 3: "This Mac is out of space."
    case 1..<20: "The file couldn't be written."
    case 20..<30: "The connection was lost."
    case 34, 36: "The site doesn't let you have this file."
    case 30..<40: "The site didn't send the whole file."
    default: "The download stopped."
    }
  }

  public static func line(_ error: any Error) -> String {
    switch (error as? POSIXError)?.code {
    case .EPERM, .EACCES:
      "Allow Visor to use the Downloads folder in System Settings, Privacy & Security, Files & Folders."
    case .ENOSPC: "This Mac is out of space."
    case .ENOENT: "The Downloads folder isn't there."
    default: error.localizedDescription
    }
  }
}
