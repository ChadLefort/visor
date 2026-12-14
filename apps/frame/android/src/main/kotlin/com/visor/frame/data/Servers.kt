package com.visor.frame.data

data class Usage(val used: Double, val total: Double)

data class TemperatureReading(val name: String, val celsius: Double)

/** Last hour, oldest first (1/min): [at] in epoch ms, [cpu] in %, [memory] in bytes, rest in bytes/s. */
data class ServerHistory(
  val at: List<Long>,
  val cpu: List<Double>,
  val memory: List<Double>,
  val recv: List<Double>,
  val sent: List<Double>,
  val read: List<Double>,
  val write: List<Double>,
  val temperature: List<Double> = emptyList(),
)

data class Server(
  val id: String,
  val name: String,
  /** `up`, `down`, `paused`, or `pending`. */
  val status: String,
  val uptime: Double?,
  val cpu: Double,
  val load: Double?,
  val cores: Int?,
  val memoryPercent: Double,
  val memory: Usage?,
  val swap: Usage?,
  val diskPercent: Double,
  val disk: Usage?,
  val recv: Double?,
  val sent: Double?,
  val temperature: Double?,
  val temperatures: List<TemperatureReading> = emptyList(),
  val containers: Int?,
  val os: String?,
  val history: ServerHistory,
)

data class BusyContainer(val name: String, val system: String, val cpu: Double)

data class Servers(val connected: Boolean, val systems: List<Server>, val containers: List<BusyContainer>)

object ServersSection {
  private fun usage(j: JsonFields?): Usage? = j?.let { Usage(it.number("used"), it.number("total")) }

  private fun history(j: JsonFields) = ServerHistory(
    at = j.numbersOrNull("at")?.map { it.toLong() } ?: emptyList(),
    cpu = j.numbersOrNull("cpu") ?: emptyList(),
    memory = j.numbersOrNull("memory") ?: emptyList(),
    recv = j.numbersOrNull("recv") ?: emptyList(),
    sent = j.numbersOrNull("sent") ?: emptyList(),
    read = j.numbersOrNull("read") ?: emptyList(),
    write = j.numbersOrNull("write") ?: emptyList(),
    temperature = j.numbersOrNull("temperature") ?: emptyList(),
  )

  private fun server(j: JsonFields): Server? = try {
    val network = j.objOrNull("network")
    Server(
      id = j.string("id"),
      name = j.string("name"),
      status = j.string("status"),
      uptime = j.numberOrNull("uptime"),
      cpu = j.number("cpu"),
      load = j.numbersOrNull("load")?.firstOrNull(),
      cores = j.numberOrNull("cores")?.toInt(),
      memoryPercent = j.number("memoryPercent"),
      memory = usage(j.objOrNull("memory")),
      swap = usage(j.objOrNull("swap")),
      diskPercent = j.number("diskPercent"),
      disk = usage(j.objOrNull("disk")),
      recv = network?.numberOrNull("recv"),
      sent = network?.numberOrNull("sent"),
      temperature = j.numberOrNull("temperature"),
      temperatures = j.listOrEmpty("temperatures") {
        try {
          TemperatureReading(it.string("name"), it.number("celsius"))
        } catch (e: BadSection) {
          null
        }
      },
      containers = j.numberOrNull("containers")?.toInt(),
      os = j.stringOrNull("os"),
      history = j.objOrNull("history")?.let(::history) ?: ServerHistory(emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList(), emptyList()),
    )
  } catch (e: BadSection) {
    null
  }

  fun parse(j: JsonFields) = Servers(
    connected = j.booleanOrNull("connected") ?: false,
    systems = j.listOrEmpty("systems", ::server),
    containers = j.listOrEmpty("containers") {
      try {
        BusyContainer(it.string("name"), it.string("system"), it.number("cpu"))
      } catch (e: BadSection) {
        null
      }
    },
  )
}
