package io.github.arialblack.totalrecall.api

import kotlinx.serialization.Serializable

/** GET /api/health */
@Serializable
data class Health(val status: String? = null, val services: Map<String, String> = emptyMap())

/** GET /api/v1/me */
@Serializable
data class Me(val email: String? = null, val name: String? = null)

/** A personal API token as Settings → Integrations lists it */
@Serializable
data class ApiTokenItem(val id: String, val name: String, val prefix: String, val client: String? = null)

/** POST /api/v1/auth/device */
@Serializable
data class DeviceExchange(val code: String, val verifier: String)

@Serializable
data class DeviceToken(val token: String, val item: ApiTokenItem, val user: Me)

/** Every /api/v1 error */
@Serializable
data class ApiErrorBody(val error: String? = null)
