import Foundation
import Network

public enum RfbEvent: Sendable {
  case connected(width: Int, height: Int, name: String)
  case framebufferUpdate([RfbRectangle])
  case serverCutText(String)
  case disconnected(String?)
}

public final class RfbClient: @unchecked Sendable {
  private let queue = DispatchQueue(label: "com.visor.vnc.rfb", qos: .userInteractive)
  private let host: String
  private let port: UInt16
  private var password: String?
  private var connection: NWConnection?
  private var continuation: AsyncStream<RfbEvent>.Continuation?
  private var buffer = Data()
  private var framebufferWidth = 0
  private var framebufferHeight = 0
  private var closed = false
  private var watched = false
  private var heldRequest: Data?

  public let events: AsyncStream<RfbEvent>

  public init(host: String, port: Int, password: String) {
    self.host = host
    self.port = UInt16(clamping: port)
    self.password = password

    var captured: AsyncStream<RfbEvent>.Continuation?
    events = AsyncStream { continuation in
      captured = continuation
    }
    continuation = captured
  }

  public func connect() {
    queue.async { [weak self] in
      self?.startConnection()
    }
  }

  public func disconnect() {
    queue.async { [weak self] in
      self?.finish(reason: nil)
    }
  }

  // oxlint-disable-next-line visor/comments -- a VNC server sends a picture only when asked
  /// The server sends each picture only once asked, so while nobody watches the next one isn't asked for.
  public func watch(_ on: Bool) {
    queue.async { [weak self] in
      guard let self else { return }

      watched = on

      if on, let request = heldRequest {
        heldRequest = nil
        sendOnQueue(request)
      }
    }
  }

  public func sendPointer(buttons: UInt8, x: Int, y: Int) {
    let data = RfbProtocol.encodePointerEvent(buttons: buttons, x: x, y: y)
    send(data)
  }

  public func sendKey(down: Bool, keysym: UInt32) {
    let data = RfbProtocol.encodeKeyEvent(down: down, keysym: keysym)
    send(data)
  }

  public func sendCutText(_ text: String) {
    let data = RfbProtocol.encodeClientCutText(text)
    send(data)
  }

  public func requestFullUpdate() {
    queue.async { [weak self] in
      guard let self, !self.closed, self.framebufferWidth > 0, self.framebufferHeight > 0 else { return }

      let data = RfbProtocol.encodeFramebufferUpdateRequest(
        incremental: false, x: 0, y: 0, width: self.framebufferWidth, height: self.framebufferHeight)
      self.sendOnQueue(data)
    }
  }

  private func startConnection() {
    guard !closed, connection == nil else { return }

    guard let nwPort = NWEndpoint.Port(rawValue: port) else {
      finish(reason: "Invalid VNC port.")
      return
    }

    let tcp = NWProtocolTCP.Options()
    tcp.noDelay = true
    let parameters = NWParameters(tls: nil, tcp: tcp)
    let conn = NWConnection(host: NWEndpoint.Host(host), port: nwPort, using: parameters)
    connection = conn

    conn.stateUpdateHandler = { [weak self] state in
      guard let self, !self.closed else { return }

      switch state {
      case .ready:
        self.beginHandshake()
      case .failed, .waiting:
        self.finish(reason: "The desktop isn't answering. It may still be starting.")
      case .cancelled:
        self.finish(reason: nil)
      default:
        break
      }
    }

    conn.start(queue: queue)
  }

  private func beginHandshake() {
    readExact(RfbProtocol.versionLength) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let versionData):
        do {
          _ = try RfbProtocol.parseServerVersion(versionData)
          self.sendOnQueue(RfbProtocol.clientVersion)
          self.readSecurityTypes()
        } catch {
          self.finish(reason: error.localizedDescription)
        }
      }
    }
  }

  private func readSecurityTypes() {
    readExact(1) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let countData):
        let count = Int(countData[countData.startIndex])

        if count == 0 {
          self.readReasonAndFail()
          return
        }

        self.readExact(count) { [weak self] typesResult in
          guard let self else { return }

          switch typesResult {
          case .failure(let error):
            self.finish(reason: error.localizedDescription)
          case .success(let typesData):
            let types = Array(typesData)

            guard types.contains(RfbProtocol.vncAuthSecurityType) else {
              self.finish(reason: RfbError.unsupportedSecurity(types).localizedDescription)
              return
            }

            self.sendOnQueue(Data([RfbProtocol.vncAuthSecurityType]))
            self.performVncAuth()
          }
        }
      }
    }
  }

  private func performVncAuth() {
    readExact(VncAuth.challengeLength) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let challenge):
        let secret = self.password ?? ""
        self.password = nil

        do {
          let response = try VncAuth.response(challenge: challenge, password: secret)
          self.sendOnQueue(response)
          self.readSecurityResult()
        } catch {
          self.finish(reason: error.localizedDescription)
        }
      }
    }
  }

  private func readSecurityResult() {
    readExact(4) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let statusData):
        let status = statusData.readUInt32BigEndian(at: 0)

        if status != 0 {
          self.readReasonAndFail()
          return
        }

        self.sendOnQueue(Data([1]))
        self.readServerInit()
      }
    }
  }

  private func readReasonAndFail() {
    readExact(4) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let lengthData):
        let length = Int(lengthData.readUInt32BigEndian(at: 0))

        guard length > 0, length < 4096 else {
          self.finish(reason: RfbError.authenticationFailed("").localizedDescription)
          return
        }

        self.readExact(length) { [weak self] reasonResult in
          guard let self else { return }

          let message = (try? reasonResult.get()).flatMap { String(data: $0, encoding: .utf8) } ?? ""
          self.finish(reason: RfbError.authenticationFailed(message).localizedDescription)
        }
      }
    }
  }

  private func readServerInit() {
    readExact(24) { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success(let header):
        let nameLength = Int(header.readUInt32BigEndian(at: 20))

        self.readExact(nameLength) { [weak self] nameResult in
          guard let self else { return }

          switch nameResult {
          case .failure(let error):
            self.finish(reason: error.localizedDescription)
          case .success(let nameData):
            var combined = header
            combined.append(nameData)

            do {
              guard let parsed = try RfbProtocol.parseServerInit(combined) else {
                self.finish(reason: RfbError.invalidPixelFormat.localizedDescription)
                return
              }

              self.enterSession(parsed.serverInit)
            } catch {
              self.finish(reason: error.localizedDescription)
            }
          }
        }
      }
    }
  }

  private func enterSession(_ serverInit: RfbServerInit) {
    framebufferWidth = serverInit.width
    framebufferHeight = serverInit.height

    var setup = Data()
    setup.append(RfbProtocol.encodeSetPixelFormat(.bgra32))
    setup.append(RfbProtocol.encodeSetEncodings([.copyRect, .raw, .desktopSize]))
    setup.append(
      RfbProtocol.encodeFramebufferUpdateRequest(
        incremental: false, x: 0, y: 0, width: serverInit.width, height: serverInit.height))
    sendOnQueue(setup)

    continuation?.yield(.connected(width: serverInit.width, height: serverInit.height, name: serverInit.name))
    pumpMessages()
  }

  private func pumpMessages() {
    guard !closed else { return }

    do {
      while let parsed = try RfbProtocol.parseServerMessage(from: buffer, bytesPerPixel: VncFramebuffer.bytesPerPixel) {
        buffer.removeFirst(parsed.consumed)
        handle(parsed.message)
      }
    } catch {
      finish(reason: error.localizedDescription)
      return
    }

    receiveChunk { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        self.finish(reason: error.localizedDescription)
      case .success:
        self.pumpMessages()
      }
    }
  }

  private func handle(_ message: RfbServerMessage) {
    switch message {
    case .framebufferUpdate(let rectangles):
      var resized = false

      for rect in rectangles {
        if case .desktopSize(let width, let height) = rect {
          framebufferWidth = width
          framebufferHeight = height
          resized = true
        }
      }

      continuation?.yield(.framebufferUpdate(rectangles))

      if framebufferWidth > 0, framebufferHeight > 0 {
        let next = RfbProtocol.encodeFramebufferUpdateRequest(
          incremental: !resized, x: 0, y: 0, width: framebufferWidth, height: framebufferHeight)

        if watched { sendOnQueue(next) } else { heldRequest = next }
      }
    case .serverCutText(let text):
      continuation?.yield(.serverCutText(text))
    case .bell, .setColourMapEntries:
      break
    }
  }

  private func readExact(_ count: Int, completion: @escaping @Sendable (Result<Data, Error>) -> Void) {
    guard !closed else {
      completion(.failure(RfbError.connectionClosed))
      return
    }

    if count == 0 {
      completion(.success(Data()))
      return
    }

    if buffer.count >= count {
      let chunk = Data(buffer.prefix(count))
      buffer.removeFirst(count)
      completion(.success(chunk))
      return
    }

    receiveChunk { [weak self] result in
      guard let self else { return }

      switch result {
      case .failure(let error):
        completion(.failure(error))
      case .success:
        self.readExact(count, completion: completion)
      }
    }
  }

  private func receiveChunk(completion: @escaping @Sendable (Result<Void, Error>) -> Void) {
    guard let connection, !closed else {
      completion(.failure(RfbError.connectionClosed))
      return
    }

    connection.receive(minimumIncompleteLength: 1, maximumLength: 262_144) { [weak self] data, _, isComplete, error in
      guard let self, !self.closed else { return }

      if let data, !data.isEmpty {
        self.buffer.append(data)
        completion(.success(()))
      } else if let error {
        completion(.failure(error))
      } else if isComplete {
        completion(.failure(RfbError.connectionClosed))
      } else {
        completion(.success(()))
      }
    }
  }

  private func send(_ data: Data) {
    queue.async { [weak self] in
      self?.sendOnQueue(data)
    }
  }

  private func sendOnQueue(_ data: Data) {
    guard let connection, !closed else { return }

    connection.send(
      content: data,
      completion: .contentProcessed { [weak self] error in
        if let error {
          self?.finish(reason: error.localizedDescription)
        }
      })
  }

  private func finish(reason: String?) {
    guard !closed else { return }

    closed = true
    password = nil
    connection?.stateUpdateHandler = nil
    connection?.cancel()
    connection = nil
    continuation?.yield(.disconnected(reason))
    continuation?.finish()
    continuation = nil
  }
}
