package com.visor.frame.data

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener

class BadSection(message: String) : Exception(message)

class JsonFields(private val o: JSONObject) {
  private fun raw(key: String): Any? = o.opt(key).takeUnless { it == null || it == JSONObject.NULL }

  fun has(key: String): Boolean = raw(key) != null

  fun string(key: String): String = raw(key) as? String ?: throw BadSection("$key isn't text")

  fun stringOrNull(key: String): String? = raw(key) as? String

  fun number(key: String): Double = (raw(key) as? Number)?.toDouble()?.takeIf { it.isFinite() }
    ?: throw BadSection("$key isn't a number")

  fun numberOrNull(key: String): Double? = (raw(key) as? Number)?.toDouble()?.takeIf { it.isFinite() }

  fun boolean(key: String): Boolean = raw(key) as? Boolean ?: throw BadSection("$key isn't true or false")

  fun booleanOrNull(key: String): Boolean? = raw(key) as? Boolean

  fun objOrNull(key: String): JsonFields? = (raw(key) as? JSONObject)?.let(::JsonFields)

  fun obj(key: String): JsonFields = objOrNull(key) ?: throw BadSection("$key isn't an object")

  private fun array(key: String) = raw(key) as? JSONArray ?: throw BadSection("$key isn't a list")

  private fun <T> JSONArray.objects(key: String, read: (JsonFields) -> T): List<T> = (0 until length()).map { index ->
    read(JsonFields(optJSONObject(index) ?: throw BadSection("$key holds a non-object")))
  }

  fun <T> list(key: String, read: (JsonFields) -> T): List<T> = array(key).objects(key, read)

  fun <T> lists(key: String, read: (JsonFields) -> T): List<List<T>> {
    val outer = array(key)
    return (0 until outer.length()).map { index ->
      (outer.optJSONArray(index) ?: throw BadSection("$key holds a non-list")).objects(key, read)
    }
  }

  fun <T : Any> listOrEmpty(key: String, read: (JsonFields) -> T?): List<T> {
    val array = raw(key) as? JSONArray ?: return emptyList()
    return (0 until array.length()).mapNotNull { index -> array.optJSONObject(index)?.let { read(JsonFields(it)) } }
  }

  fun stringsOrNull(key: String): List<String>? {
    val array = raw(key) as? JSONArray ?: return null
    return (0 until array.length()).mapNotNull { array.opt(it) as? String }
  }

  fun numbersOrNull(key: String): List<Double>? {
    val array = raw(key) as? JSONArray ?: return null
    return (0 until array.length()).map { (array.opt(it) as? Number)?.toDouble() ?: return null }
  }

  fun stringMap(key: String): Map<String, String> {
    val inner = raw(key) as? JSONObject ?: throw BadSection("$key isn't an object")
    val out = LinkedHashMap<String, String>()
    for (name in inner.keys()) (inner.opt(name) as? String)?.let { out[name] = it }
    return out
  }

  companion object {
    fun parse(data: String): JsonFields = try {
      JsonFields(JSONTokener(data).nextValue() as? JSONObject ?: throw BadSection("not an object"))
    } catch (e: JSONException) {
      throw BadSection("not JSON")
    }
  }
}
