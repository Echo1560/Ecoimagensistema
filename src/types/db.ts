
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "acceso_expediente": {
                  Row: {
                    "fecha": string,"id": number,"paciente_id": number,"recurso": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "fecha"?: string,"id"?: never,"paciente_id": number,"recurso": string,"usuario_id": string
                  }
                  Update: {
                    "fecha"?: string,"id"?: never,"paciente_id"?: number,"recurso"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "acceso_expediente_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "acceso_expediente_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    }
                  ]
                },"agenda_bloqueo": {
                  Row: {
                    "activo": boolean,"area": string | null,"created_at": string,"created_by": string | null,"fecha": string,"hora_fin": string | null,"hora_inicio": string | null,"id": number,"motivo": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area"?: string | null,"created_at"?: string,"created_by"?: string | null,"fecha": string,"hora_fin"?: string | null,"hora_inicio"?: string | null,"id"?: never,"motivo": string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string | null,"created_at"?: string,"created_by"?: string | null,"fecha"?: string,"hora_fin"?: string | null,"hora_inicio"?: string | null,"id"?: never,"motivo"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agenda_bloqueo_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                },"agenda_horario": {
                  Row: {
                    "activo": boolean,"area": string,"created_at": string,"created_by": string | null,"dia_semana": number,"duracion_min": number,"hora_fin": string,"hora_inicio": string,"id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area": string,"created_at"?: string,"created_by"?: string | null,"dia_semana": number,"duracion_min": number,"hora_fin": string,"hora_inicio": string,"id"?: never,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string,"created_at"?: string,"created_by"?: string | null,"dia_semana"?: number,"duracion_min"?: number,"hora_fin"?: string,"hora_inicio"?: string,"id"?: never,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "agenda_horario_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                },"archivo_estudio": {
                  Row: {
                    "created_at": string,"created_by": string,"estudio_id": number,"id": number,"nombre_original": string,"ruta": string,"tamano_bytes": number,"tipo_mime": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by": string,"estudio_id": number,"id"?: never,"nombre_original": string,"ruta": string,"tamano_bytes": number,"tipo_mime": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string,"estudio_id"?: number,"id"?: never,"nombre_original"?: string,"ruta"?: string,"tamano_bytes"?: number,"tipo_mime"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "archivo_estudio_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "archivo_estudio_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "archivo_estudio_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    }
                  ]
                },"area": {
                  Row: {
                    "codigo": string,"nombre": string,"prefijo_turno": string
                  }
                  ComputedFields: never
                  Insert: {
                    "codigo": string,"nombre": string,"prefijo_turno": string
                  }
                  Update: {
                    "codigo"?: string,"nombre"?: string,"prefijo_turno"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "accion": string,"antes": Json | null,"despues": Json | null,"fecha": string,"id": number,"registro_id": string,"tabla": string,"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accion": string,"antes"?: Json | null,"despues"?: Json | null,"fecha"?: string,"id"?: never,"registro_id": string,"tabla": string,"usuario_id"?: string | null
                  }
                  Update: {
                    "accion"?: string,"antes"?: Json | null,"despues"?: Json | null,"fecha"?: string,"id"?: never,"registro_id"?: string,"tabla"?: string,"usuario_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"autorizacion_lote_rojo": {
                  Row: {
                    "autorizado_por": string,"created_at": string,"id": number,"lote_id": number,"motivo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "autorizado_por": string,"created_at"?: string,"id"?: never,"lote_id": number,"motivo": string
                  }
                  Update: {
                    "autorizado_por"?: string,"created_at"?: string,"id"?: never,"lote_id"?: number,"motivo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "autorizacion_lote_rojo_lote_id_fkey"
      columns: ["lote_id"]
isOneToOne: true
      referencedRelation: "lote"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "autorizacion_lote_rojo_lote_id_fkey"
      columns: ["lote_id"]
isOneToOne: true
      referencedRelation: "v_lote_semaforo"
      referencedColumns: ["lote_id"]
    }
                  ]
                },"cierre_caja": {
                  Row: {
                    "created_at": string,"created_by": string | null,"devoluciones_efectivo": number,"devoluciones_transferencia": number,"diferencia": number,"efectivo_contado": number,"efectivo_esperado": number,"egresos_efectivo": number,"fondo_inicial": number,"id": number,"ingresos_efectivo": number,"numero": number,"observacion": string | null,"pagos_efectivo": number,"pagos_transferencia": number,"sesion_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"devoluciones_efectivo": number,"devoluciones_transferencia": number,"diferencia": number,"efectivo_contado": number,"efectivo_esperado": number,"egresos_efectivo": number,"fondo_inicial": number,"id"?: never,"ingresos_efectivo": number,"numero": number,"observacion"?: string | null,"pagos_efectivo": number,"pagos_transferencia": number,"sesion_id": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"devoluciones_efectivo"?: number,"devoluciones_transferencia"?: number,"diferencia"?: number,"efectivo_contado"?: number,"efectivo_esperado"?: number,"egresos_efectivo"?: number,"fondo_inicial"?: number,"id"?: never,"ingresos_efectivo"?: number,"numero"?: number,"observacion"?: string | null,"pagos_efectivo"?: number,"pagos_transferencia"?: number,"sesion_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cierre_caja_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"cita": {
                  Row: {
                    "area": string,"created_at": string,"created_by": string | null,"duracion_min": number,"estado": string,"fecha": string,"forzada": boolean,"hora": string,"id": number,"motivo_cancelacion": string | null,"motivo_forzado": string | null,"nombre_rapido": string | null,"nota": string | null,"orden_id": number | null,"paciente_id": number | null,"servicio_id": number,"telefono_rapido": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"created_at"?: string,"created_by"?: string | null,"duracion_min": number,"estado"?: string,"fecha": string,"forzada"?: boolean,"hora": string,"id"?: never,"motivo_cancelacion"?: string | null,"motivo_forzado"?: string | null,"nombre_rapido"?: string | null,"nota"?: string | null,"orden_id"?: number | null,"paciente_id"?: number | null,"servicio_id": number,"telefono_rapido"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "area"?: string,"created_at"?: string,"created_by"?: string | null,"duracion_min"?: number,"estado"?: string,"fecha"?: string,"forzada"?: boolean,"hora"?: string,"id"?: never,"motivo_cancelacion"?: string | null,"motivo_forzado"?: string | null,"nombre_rapido"?: string | null,"nota"?: string | null,"orden_id"?: number | null,"paciente_id"?: number | null,"servicio_id"?: number,"telefono_rapido"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cita_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "cita_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: true
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cita_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cita_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cita_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"config_resumen_diario": {
                  Row: {
                    "hora": string,"id": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hora"?: string,"id"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "hora"?: string,"id"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"conteo_denominacion": {
                  Row: {
                    "cantidad": number,"cierre_id": number,"created_at": string,"created_by": string | null,"denominacion": number,"id": number,"subtotal": number | null,"tipo": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cantidad": number,"cierre_id": number,"created_at"?: string,"created_by"?: string | null,"denominacion": number,"id"?: never,"subtotal"?: never,"tipo": string,"updated_at"?: string
                  }
                  Update: {
                    "cantidad"?: number,"cierre_id"?: number,"created_at"?: string,"created_by"?: string | null,"denominacion"?: number,"id"?: never,"subtotal"?: never,"tipo"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conteo_denominacion_cierre_id_fkey"
      columns: ["cierre_id"]
isOneToOne: false
      referencedRelation: "cierre_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"correccion_informe": {
                  Row: {
                    "creado_por": string,"created_at": string,"descartado_at": string | null,"descartado_por": string | null,"estudio_id": number,"firmado_at": string | null,"firmado_nombre": string | null,"firmado_por": string | null,"firmado_registro": string | null,"id": number,"motivo": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "creado_por": string,"created_at"?: string,"descartado_at"?: string | null,"descartado_por"?: string | null,"estudio_id": number,"firmado_at"?: string | null,"firmado_nombre"?: string | null,"firmado_por"?: string | null,"firmado_registro"?: string | null,"id"?: never,"motivo": string,"updated_at"?: string,"version": number
                  }
                  Update: {
                    "creado_por"?: string,"created_at"?: string,"descartado_at"?: string | null,"descartado_por"?: string | null,"estudio_id"?: number,"firmado_at"?: string | null,"firmado_nombre"?: string | null,"firmado_por"?: string | null,"firmado_registro"?: string | null,"id"?: never,"motivo"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "correccion_informe_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "correccion_informe_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "correccion_informe_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    }
                  ]
                },"costo_insumo": {
                  Row: {
                    "costo_unitario": number,"created_at": string,"created_by": string | null,"id": number,"insumo_id": number,"nota": string | null,"vigente_desde": string
                  }
                  ComputedFields: never
                  Insert: {
                    "costo_unitario": number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"insumo_id": number,"nota"?: string | null,"vigente_desde": string
                  }
                  Update: {
                    "costo_unitario"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"insumo_id"?: number,"nota"?: string | null,"vigente_desde"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "costo_insumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "costo_insumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    }
                  ]
                },"datos_centro": {
                  Row: {
                    "correo": string | null,"created_at": string,"direccion": string | null,"id": number,"logo_mono_ruta": string | null,"logo_ruta": string | null,"nombre_comercial": string,"razon_social": string | null,"ruc": string | null,"telefonos": string | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "correo"?: string | null,"created_at"?: string,"direccion"?: string | null,"id"?: number,"logo_mono_ruta"?: string | null,"logo_ruta"?: string | null,"nombre_comercial": string,"razon_social"?: string | null,"ruc"?: string | null,"telefonos"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "correo"?: string | null,"created_at"?: string,"direccion"?: string | null,"id"?: number,"logo_mono_ruta"?: string | null,"logo_ruta"?: string | null,"nombre_comercial"?: string,"razon_social"?: string | null,"ruc"?: string | null,"telefonos"?: string | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"descarga_resultado": {
                  Row: {
                    "archivo_id": number | null,"enlace_id": number,"estudio_id": number,"fecha": string,"id": number,"recurso": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archivo_id"?: number | null,"enlace_id": number,"estudio_id": number,"fecha"?: string,"id"?: never,"recurso": string
                  }
                  Update: {
                    "archivo_id"?: number | null,"enlace_id"?: number,"estudio_id"?: number,"fecha"?: string,"id"?: never,"recurso"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "descarga_resultado_archivo_id_fkey"
      columns: ["archivo_id"]
isOneToOne: false
      referencedRelation: "archivo_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "descarga_resultado_enlace_id_fkey"
      columns: ["enlace_id"]
isOneToOne: false
      referencedRelation: "enlace_resultado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "descarga_resultado_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "descarga_resultado_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "descarga_resultado_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    }
                  ]
                },"devolucion": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": number,"metodo": string,"monto": number,"motivo": string,"orden_id": number,"pago_id": number,"sesion_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: never,"metodo": string,"monto": number,"motivo": string,"orden_id": number,"pago_id": number,"sesion_id": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: never,"metodo"?: string,"monto"?: number,"motivo"?: string,"orden_id"?: number,"pago_id"?: number,"sesion_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "devolucion_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devolucion_pago_id_fkey"
      columns: ["pago_id"]
isOneToOne: true
      referencedRelation: "pago"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devolucion_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"egreso": {
                  Row: {
                    "anulado_at": string | null,"anulado_por": string | null,"categoria": string,"comprobante": string | null,"concepto": string,"created_at": string,"created_by": string | null,"fecha_pago": string,"forma_pago": string,"id": number,"monto": number,"motivo_anulacion": string | null,"proveedor_id": number | null,"ruc": string | null,"sesion_id": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"categoria": string,"comprobante"?: string | null,"concepto": string,"created_at"?: string,"created_by"?: string | null,"fecha_pago": string,"forma_pago": string,"id"?: never,"monto": number,"motivo_anulacion"?: string | null,"proveedor_id"?: number | null,"ruc"?: string | null,"sesion_id"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"categoria"?: string,"comprobante"?: string | null,"concepto"?: string,"created_at"?: string,"created_by"?: string | null,"fecha_pago"?: string,"forma_pago"?: string,"id"?: never,"monto"?: number,"motivo_anulacion"?: string | null,"proveedor_id"?: number | null,"ruc"?: string | null,"sesion_id"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "egreso_proveedor_id_fkey"
      columns: ["proveedor_id"]
isOneToOne: false
      referencedRelation: "proveedor"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "egreso_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"enlace_resultado": {
                  Row: {
                    "bloqueado_hasta": string | null,"created_at": string,"created_by": string | null,"expira_at": string,"fallos_totales": number,"id": number,"intentos_fallidos": number,"notificacion_id": number | null,"orden_id": number,"token_hash": string,"ultimo_acceso_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bloqueado_hasta"?: string | null,"created_at"?: string,"created_by"?: string | null,"expira_at": string,"fallos_totales"?: number,"id"?: never,"intentos_fallidos"?: number,"notificacion_id"?: number | null,"orden_id": number,"token_hash": string,"ultimo_acceso_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "bloqueado_hasta"?: string | null,"created_at"?: string,"created_by"?: string | null,"expira_at"?: string,"fallos_totales"?: number,"id"?: never,"intentos_fallidos"?: number,"notificacion_id"?: number | null,"orden_id"?: number,"token_hash"?: string,"ultimo_acceso_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "enlace_resultado_notificacion_id_fkey"
      columns: ["notificacion_id"]
isOneToOne: true
      referencedRelation: "notificacion"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "enlace_resultado_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    }
                  ]
                },"estudio": {
                  Row: {
                    "area": string,"created_at": string,"entregado_at": string | null,"entregado_por": string | null,"estado": string,"fecha_compromiso": string,"id": number,"iniciado_at": string | null,"iniciado_por": string | null,"observaciones": string | null,"orden_id": number,"precio_unitario": number,"servicio_id": number,"tiempo_entrega": string,"updated_at": string,"validado_at": string | null,"validado_nombre": string | null,"validado_por": string | null,"validado_registro": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"created_at"?: string,"entregado_at"?: string | null,"entregado_por"?: string | null,"estado"?: string,"fecha_compromiso": string,"id"?: never,"iniciado_at"?: string | null,"iniciado_por"?: string | null,"observaciones"?: string | null,"orden_id": number,"precio_unitario": number,"servicio_id": number,"tiempo_entrega": string,"updated_at"?: string,"validado_at"?: string | null,"validado_nombre"?: string | null,"validado_por"?: string | null,"validado_registro"?: string | null
                  }
                  Update: {
                    "area"?: string,"created_at"?: string,"entregado_at"?: string | null,"entregado_por"?: string | null,"estado"?: string,"fecha_compromiso"?: string,"id"?: never,"iniciado_at"?: string | null,"iniciado_por"?: string | null,"observaciones"?: string | null,"orden_id"?: number,"precio_unitario"?: number,"servicio_id"?: number,"tiempo_entrega"?: string,"updated_at"?: string,"validado_at"?: string | null,"validado_nombre"?: string | null,"validado_por"?: string | null,"validado_registro"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "estudio_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "estudio_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estudio_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"exportacion_reporte": {
                  Row: {
                    "desde": string | null,"detalle": string | null,"fecha": string,"hasta": string | null,"id": number,"reporte": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "desde"?: string | null,"detalle"?: string | null,"fecha"?: string,"hasta"?: string | null,"id"?: never,"reporte": string,"usuario_id": string
                  }
                  Update: {
                    "desde"?: string | null,"detalle"?: string | null,"fecha"?: string,"hasta"?: string | null,"id"?: never,"reporte"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"faltante_consumo": {
                  Row: {
                    "cantidad": number,"cantidad_requerida": number,"causa": string,"created_at": string,"estudio_id": number,"id": number,"insumo_id": number,"nota_resolucion": string | null,"resuelto": boolean,"resuelto_at": string | null,"resuelto_por": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cantidad": number,"cantidad_requerida": number,"causa": string,"created_at"?: string,"estudio_id": number,"id"?: never,"insumo_id": number,"nota_resolucion"?: string | null,"resuelto"?: boolean,"resuelto_at"?: string | null,"resuelto_por"?: string | null
                  }
                  Update: {
                    "cantidad"?: number,"cantidad_requerida"?: number,"causa"?: string,"created_at"?: string,"estudio_id"?: number,"id"?: never,"insumo_id"?: number,"nota_resolucion"?: string | null,"resuelto"?: boolean,"resuelto_at"?: string | null,"resuelto_por"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    }
                  ]
                },"importacion": {
                  Row: {
                    "actualizadas": number,"archivo": string | null,"created_at": string,"filas": number,"id": number,"nuevas": number,"sin_cambios": number,"tipo": string,"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actualizadas"?: number,"archivo"?: string | null,"created_at"?: string,"filas"?: number,"id"?: never,"nuevas"?: number,"sin_cambios"?: number,"tipo": string,"usuario_id"?: string | null
                  }
                  Update: {
                    "actualizadas"?: number,"archivo"?: string | null,"created_at"?: string,"filas"?: number,"id"?: never,"nuevas"?: number,"sin_cambios"?: number,"tipo"?: string,"usuario_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"informe_imagen": {
                  Row: {
                    "conclusion": string,"creado_por": string,"created_at": string,"descartado_at": string | null,"descartado_por": string | null,"estado": string,"estudio_id": number,"firmado_at": string | null,"firmado_nombre": string | null,"firmado_por": string | null,"firmado_registro": string | null,"id": number,"motivo": string | null,"plantilla_id": number | null,"plantilla_nombre": string | null,"secciones": NonNullable<Json>,"titulo": string,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conclusion"?: string,"creado_por": string,"created_at"?: string,"descartado_at"?: string | null,"descartado_por"?: string | null,"estado"?: string,"estudio_id": number,"firmado_at"?: string | null,"firmado_nombre"?: string | null,"firmado_por"?: string | null,"firmado_registro"?: string | null,"id"?: never,"motivo"?: string | null,"plantilla_id"?: number | null,"plantilla_nombre"?: string | null,"secciones": NonNullable<Json>,"titulo": string,"updated_at"?: string,"version": number
                  }
                  Update: {
                    "conclusion"?: string,"creado_por"?: string,"created_at"?: string,"descartado_at"?: string | null,"descartado_por"?: string | null,"estado"?: string,"estudio_id"?: number,"firmado_at"?: string | null,"firmado_nombre"?: string | null,"firmado_por"?: string | null,"firmado_registro"?: string | null,"id"?: never,"motivo"?: string | null,"plantilla_id"?: number | null,"plantilla_nombre"?: string | null,"secciones"?: NonNullable<Json>,"titulo"?: string,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "informe_imagen_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "informe_imagen_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "informe_imagen_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "informe_imagen_plantilla_id_fkey"
      columns: ["plantilla_id"]
isOneToOne: false
      referencedRelation: "plantilla_informe"
      referencedColumns: ["id"]
    }
                  ]
                },"ingreso_extraordinario": {
                  Row: {
                    "anulado_at": string | null,"anulado_por": string | null,"concepto": string,"created_at": string,"created_by": string | null,"fecha": string,"forma_pago": string,"id": number,"monto": number,"motivo_anulacion": string | null,"referencia": string | null,"sesion_id": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"concepto": string,"created_at"?: string,"created_by"?: string | null,"fecha": string,"forma_pago": string,"id"?: never,"monto": number,"motivo_anulacion"?: string | null,"referencia"?: string | null,"sesion_id"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"concepto"?: string,"created_at"?: string,"created_by"?: string | null,"fecha"?: string,"forma_pago"?: string,"id"?: never,"monto"?: number,"motivo_anulacion"?: string | null,"referencia"?: string | null,"sesion_id"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ingreso_extraordinario_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"insumo": {
                  Row: {
                    "activo": boolean,"area": string | null,"categoria": string,"codigo": string,"controla_caducidad": boolean,"created_at": string,"id": number,"nombre": string,"stock_minimo": number,"unidad": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area"?: string | null,"categoria": string,"codigo": string,"controla_caducidad"?: boolean,"created_at"?: string,"id"?: never,"nombre": string,"stock_minimo"?: number,"unidad": string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string | null,"categoria"?: string,"codigo"?: string,"controla_caducidad"?: boolean,"created_at"?: string,"id"?: never,"nombre"?: string,"stock_minimo"?: number,"unidad"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "insumo_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                },"limite_critico": {
                  Row: {
                    "activo": boolean,"created_at": string,"critico_alto": number | null,"critico_bajo": number | null,"edad_max_meses": number | null,"edad_min_meses": number | null,"id": number,"parametro_id": number,"sexo": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"created_at"?: string,"critico_alto"?: number | null,"critico_bajo"?: number | null,"edad_max_meses"?: number | null,"edad_min_meses"?: number | null,"id"?: never,"parametro_id": number,"sexo"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"created_at"?: string,"critico_alto"?: number | null,"critico_bajo"?: number | null,"edad_max_meses"?: number | null,"edad_min_meses"?: number | null,"id"?: never,"parametro_id"?: number,"sexo"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "limite_critico_parametro_id_fkey"
      columns: ["parametro_id"]
isOneToOne: false
      referencedRelation: "parametro_lab"
      referencedColumns: ["id"]
    }
                  ]
                },"lista_reposicion": {
                  Row: {
                    "created_at": string,"estado": string,"id": number,"insumo_id": number,"movimiento_id": number | null,"pedido_at": string | null,"pedido_por": string | null,"recibido_at": string | null,"recibido_movimiento_id": number | null,"stock_detectado": number,"stock_minimo": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"estado"?: string,"id"?: never,"insumo_id": number,"movimiento_id"?: number | null,"pedido_at"?: string | null,"pedido_por"?: string | null,"recibido_at"?: string | null,"recibido_movimiento_id"?: number | null,"stock_detectado": number,"stock_minimo": number
                  }
                  Update: {
                    "created_at"?: string,"estado"?: string,"id"?: never,"insumo_id"?: number,"movimiento_id"?: number | null,"pedido_at"?: string | null,"pedido_por"?: string | null,"recibido_at"?: string | null,"recibido_movimiento_id"?: number | null,"stock_detectado"?: number,"stock_minimo"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "lista_reposicion_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lista_reposicion_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    },{
      foreignKeyName: "lista_reposicion_movimiento_id_fkey"
      columns: ["movimiento_id"]
isOneToOne: false
      referencedRelation: "movimiento_inventario"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lista_reposicion_recibido_movimiento_id_fkey"
      columns: ["recibido_movimiento_id"]
isOneToOne: false
      referencedRelation: "movimiento_inventario"
      referencedColumns: ["id"]
    }
                  ]
                },"lote": {
                  Row: {
                    "cantidad_disponible": number,"created_at": string,"created_by": string | null,"fecha_caducidad": string | null,"generico": boolean,"id": number,"insumo_id": number,"numero_lote": string,"proveedor_id": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cantidad_disponible"?: number,"created_at"?: string,"created_by"?: string | null,"fecha_caducidad"?: string | null,"generico"?: boolean,"id"?: never,"insumo_id": number,"numero_lote": string,"proveedor_id"?: number | null
                  }
                  Update: {
                    "cantidad_disponible"?: number,"created_at"?: string,"created_by"?: string | null,"fecha_caducidad"?: string | null,"generico"?: boolean,"id"?: never,"insumo_id"?: number,"numero_lote"?: string,"proveedor_id"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lote_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lote_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    },{
      foreignKeyName: "lote_proveedor_id_fkey"
      columns: ["proveedor_id"]
isOneToOne: false
      referencedRelation: "proveedor"
      referencedColumns: ["id"]
    }
                  ]
                },"medico": {
                  Row: {
                    "activo": boolean,"clave": string | null,"created_at": string,"created_by": string | null,"especialidad": string | null,"fusionado_at": string | null,"fusionado_en_id": number | null,"fusionado_por": string | null,"id": number,"institucion": string | null,"motivo_fusion": string | null,"nombres": string,"telefono": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"clave"?: never,"created_at"?: string,"created_by"?: string | null,"especialidad"?: string | null,"fusionado_at"?: string | null,"fusionado_en_id"?: number | null,"fusionado_por"?: string | null,"id"?: never,"institucion"?: string | null,"motivo_fusion"?: string | null,"nombres": string,"telefono"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"clave"?: never,"created_at"?: string,"created_by"?: string | null,"especialidad"?: string | null,"fusionado_at"?: string | null,"fusionado_en_id"?: number | null,"fusionado_por"?: string | null,"id"?: never,"institucion"?: string | null,"motivo_fusion"?: string | null,"nombres"?: string,"telefono"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "medico_fusionado_en_id_fkey"
      columns: ["fusionado_en_id"]
isOneToOne: false
      referencedRelation: "medico"
      referencedColumns: ["id"]
    }
                  ]
                },"movimiento_inventario": {
                  Row: {
                    "cantidad": number,"created_at": string,"estudio_id": number | null,"id": number,"insumo_id": number,"lote_id": number,"motivo": string | null,"proveedor_id": number | null,"saldo_lote": number,"tipo": string,"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cantidad": number,"created_at"?: string,"estudio_id"?: number | null,"id"?: never,"insumo_id": number,"lote_id": number,"motivo"?: string | null,"proveedor_id"?: number | null,"saldo_lote": number,"tipo": string,"usuario_id"?: string | null
                  }
                  Update: {
                    "cantidad"?: number,"created_at"?: string,"estudio_id"?: number | null,"id"?: never,"insumo_id"?: number,"lote_id"?: number,"motivo"?: string | null,"proveedor_id"?: number | null,"saldo_lote"?: number,"tipo"?: string,"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_lote_fk"
      columns: ["lote_id","insumo_id"]
isOneToOne: false
      referencedRelation: "lote"
      referencedColumns: ["id","insumo_id"]
    },{
      foreignKeyName: "movimiento_inventario_lote_fk"
      columns: ["lote_id","insumo_id"]
isOneToOne: false
      referencedRelation: "v_lote_semaforo"
      referencedColumns: ["lote_id","insumo_id"]
    },{
      foreignKeyName: "movimiento_inventario_proveedor_id_fkey"
      columns: ["proveedor_id"]
isOneToOne: false
      referencedRelation: "proveedor"
      referencedColumns: ["id"]
    }
                  ]
                },"notificacion": {
                  Row: {
                    "canal": string,"created_at": string,"destinatario": string,"enviada_at": string | null,"estado": string,"estudio_id": number | null,"id": number,"intentos": number,"orden_id": number | null,"paciente_id": number | null,"payload": Json | null,"proximo_intento_at": string,"resumen_fecha": string | null,"resumen_version": number | null,"solicitud_id": number | null,"tipo": string,"ultimo_error": string | null,"updated_at": string,"usuario_id": string | null,"vence_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canal"?: string,"created_at"?: string,"destinatario": string,"enviada_at"?: string | null,"estado"?: string,"estudio_id"?: number | null,"id"?: never,"intentos"?: number,"orden_id"?: number | null,"paciente_id"?: number | null,"payload"?: Json | null,"proximo_intento_at"?: string,"resumen_fecha"?: string | null,"resumen_version"?: number | null,"solicitud_id"?: number | null,"tipo": string,"ultimo_error"?: string | null,"updated_at"?: string,"usuario_id"?: string | null,"vence_at": string
                  }
                  Update: {
                    "canal"?: string,"created_at"?: string,"destinatario"?: string,"enviada_at"?: string | null,"estado"?: string,"estudio_id"?: number | null,"id"?: never,"intentos"?: number,"orden_id"?: number | null,"paciente_id"?: number | null,"payload"?: Json | null,"proximo_intento_at"?: string,"resumen_fecha"?: string | null,"resumen_version"?: number | null,"solicitud_id"?: number | null,"tipo"?: string,"ultimo_error"?: string | null,"updated_at"?: string,"usuario_id"?: string | null,"vence_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notificacion_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_resumen_fecha_fkey"
      columns: ["resumen_fecha"]
isOneToOne: false
      referencedRelation: "resumen_diario"
      referencedColumns: ["fecha"]
    },{
      foreignKeyName: "notificacion_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: false
      referencedRelation: "perfil_usuario"
      referencedColumns: ["id"]
    }
                  ]
                },"notificacion_critico": {
                  Row: {
                    "correccion_id": number | null,"created_at": string,"estudio_id": number,"id": number,"medio": string,"notificado_a": string,"notificado_at": string,"registrado_por": string
                  }
                  ComputedFields: never
                  Insert: {
                    "correccion_id"?: number | null,"created_at"?: string,"estudio_id": number,"id"?: never,"medio": string,"notificado_a": string,"notificado_at": string,"registrado_por": string
                  }
                  Update: {
                    "correccion_id"?: number | null,"created_at"?: string,"estudio_id"?: number,"id"?: never,"medio"?: string,"notificado_a"?: string,"notificado_at"?: string,"registrado_por"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notificacion_critico_correccion_id_fkey"
      columns: ["correccion_id"]
isOneToOne: false
      referencedRelation: "correccion_informe"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_critico_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_critico_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notificacion_critico_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    }
                  ]
                },"orden": {
                  Row: {
                    "adjunto_orden": string | null,"anulado_at": string | null,"anulado_por": string | null,"codigo": string,"created_at": string,"created_by": string | null,"descuento": number,"descuento_autorizado_por": string | null,"descuento_motivo": string | null,"estado_pago": string,"fecha": string,"id": number,"medico_id": number | null,"medico_solicitante": string | null,"motivo_anulacion": string | null,"origen": string,"paciente_id": number,"subtotal": number,"total": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adjunto_orden"?: string | null,"anulado_at"?: string | null,"anulado_por"?: string | null,"codigo": string,"created_at"?: string,"created_by"?: string | null,"descuento"?: number,"descuento_autorizado_por"?: string | null,"descuento_motivo"?: string | null,"estado_pago"?: string,"fecha": string,"id"?: never,"medico_id"?: number | null,"medico_solicitante"?: string | null,"motivo_anulacion"?: string | null,"origen": string,"paciente_id": number,"subtotal": number,"total"?: never,"updated_at"?: string
                  }
                  Update: {
                    "adjunto_orden"?: string | null,"anulado_at"?: string | null,"anulado_por"?: string | null,"codigo"?: string,"created_at"?: string,"created_by"?: string | null,"descuento"?: number,"descuento_autorizado_por"?: string | null,"descuento_motivo"?: string | null,"estado_pago"?: string,"fecha"?: string,"id"?: never,"medico_id"?: number | null,"medico_solicitante"?: string | null,"motivo_anulacion"?: string | null,"origen"?: string,"paciente_id"?: number,"subtotal"?: number,"total"?: never,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "orden_medico_id_fkey"
      columns: ["medico_id"]
isOneToOne: false
      referencedRelation: "medico"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    }
                  ]
                },"paciente": {
                  Row: {
                    "apellidos": string,"busqueda": string | null,"correo": string | null,"created_at": string,"created_by": string | null,"direccion": string | null,"fecha_nacimiento": string,"id": number,"identificacion": string,"nombres": string,"representante": string | null,"sexo": string,"telefono": string,"tipo_identificacion": string,"updated_at": string,"edad": string | null
                  }
                  ComputedFields: "edad"
                  Insert: {
                    "apellidos": string,"busqueda"?: never,"correo"?: string | null,"created_at"?: string,"created_by"?: string | null,"direccion"?: string | null,"fecha_nacimiento": string,"id"?: never,"identificacion": string,"nombres": string,"representante"?: string | null,"sexo": string,"telefono": string,"tipo_identificacion": string,"updated_at"?: string
                  }
                  Update: {
                    "apellidos"?: string,"busqueda"?: never,"correo"?: string | null,"created_at"?: string,"created_by"?: string | null,"direccion"?: string | null,"fecha_nacimiento"?: string,"id"?: never,"identificacion"?: string,"nombres"?: string,"representante"?: string | null,"sexo"?: string,"telefono"?: string,"tipo_identificacion"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"pago": {
                  Row: {
                    "anulado_at": string | null,"anulado_por": string | null,"created_at": string,"created_by": string | null,"id": number,"metodo": string,"monto": number,"motivo_anulacion": string | null,"orden_id": number,"referencia": string | null,"sesion_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: never,"metodo": string,"monto": number,"motivo_anulacion"?: string | null,"orden_id": number,"referencia"?: string | null,"sesion_id": number,"updated_at"?: string
                  }
                  Update: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: never,"metodo"?: string,"monto"?: number,"motivo_anulacion"?: string | null,"orden_id"?: number,"referencia"?: string | null,"sesion_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pago_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pago_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"parametro_lab": {
                  Row: {
                    "activo": boolean,"codigo": string,"created_at": string,"decimales": number,"id": number,"loinc": string | null,"nombre": string,"obligatorio": boolean,"opciones": (string)[] | null,"posicion": number,"servicio_id": number,"tipo": string,"unidad": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"codigo": string,"created_at"?: string,"decimales"?: number,"id"?: never,"loinc"?: string | null,"nombre": string,"obligatorio"?: boolean,"opciones"?: (string)[] | null,"posicion"?: number,"servicio_id": number,"tipo"?: string,"unidad"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"codigo"?: string,"created_at"?: string,"decimales"?: number,"id"?: never,"loinc"?: string | null,"nombre"?: string,"obligatorio"?: boolean,"opciones"?: (string)[] | null,"posicion"?: number,"servicio_id"?: number,"tipo"?: string,"unidad"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "parametro_lab_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"perfil_examen": {
                  Row: {
                    "activo": boolean,"created_at": string,"created_by": string | null,"id": number,"nombre": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: never,"nombre": string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"created_at"?: string,"created_by"?: string | null,"id"?: never,"nombre"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"perfil_examen_servicio": {
                  Row: {
                    "activo": boolean,"created_at": string,"id": number,"perfil_id": number,"servicio_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"created_at"?: string,"id"?: never,"perfil_id": number,"servicio_id": number,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"created_at"?: string,"id"?: never,"perfil_id"?: number,"servicio_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "perfil_examen_servicio_perfil_id_fkey"
      columns: ["perfil_id"]
isOneToOne: false
      referencedRelation: "perfil_examen"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "perfil_examen_servicio_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"perfil_usuario": {
                  Row: {
                    "activo": boolean,"area": string | null,"created_at": string,"id": string,"nombre": string,"registro_profesional": string | null,"rol": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area"?: string | null,"created_at"?: string,"id": string,"nombre": string,"registro_profesional"?: string | null,"rol": string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string | null,"created_at"?: string,"id"?: string,"nombre"?: string,"registro_profesional"?: string | null,"rol"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "perfil_usuario_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                },"plantilla_informe": {
                  Row: {
                    "activo": boolean,"area": string,"conclusion": string,"created_at": string,"id": number,"nombre": string,"secciones": NonNullable<Json>,"servicio_id": number | null,"titulo": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area": string,"conclusion"?: string,"created_at"?: string,"id"?: never,"nombre": string,"secciones": NonNullable<Json>,"servicio_id"?: number | null,"titulo": string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string,"conclusion"?: string,"created_at"?: string,"id"?: never,"nombre"?: string,"secciones"?: NonNullable<Json>,"servicio_id"?: number | null,"titulo"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "plantilla_informe_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "plantilla_informe_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"proveedor": {
                  Row: {
                    "activo": boolean,"contacto": string | null,"correo": string | null,"created_at": string,"id": number,"nombre": string,"ruc": string | null,"telefono": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"contacto"?: string | null,"correo"?: string | null,"created_at"?: string,"id"?: never,"nombre": string,"ruc"?: string | null,"telefono"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"contacto"?: string | null,"correo"?: string | null,"created_at"?: string,"id"?: never,"nombre"?: string,"ruc"?: string | null,"telefono"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"rango_referencia": {
                  Row: {
                    "activo": boolean,"created_at": string,"edad_max_meses": number | null,"edad_min_meses": number | null,"id": number,"maximo": number | null,"minimo": number | null,"parametro_id": number,"sexo": string | null,"texto": string | null,"updated_at": string,"valores_normales": (string)[] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"created_at"?: string,"edad_max_meses"?: number | null,"edad_min_meses"?: number | null,"id"?: never,"maximo"?: number | null,"minimo"?: number | null,"parametro_id": number,"sexo"?: string | null,"texto"?: string | null,"updated_at"?: string,"valores_normales"?: (string)[] | null
                  }
                  Update: {
                    "activo"?: boolean,"created_at"?: string,"edad_max_meses"?: number | null,"edad_min_meses"?: number | null,"id"?: never,"maximo"?: number | null,"minimo"?: number | null,"parametro_id"?: number,"sexo"?: string | null,"texto"?: string | null,"updated_at"?: string,"valores_normales"?: (string)[] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "rango_referencia_parametro_id_fkey"
      columns: ["parametro_id"]
isOneToOne: false
      referencedRelation: "parametro_lab"
      referencedColumns: ["id"]
    }
                  ]
                },"reapertura_caja": {
                  Row: {
                    "cierre_id": number,"created_at": string,"created_by": string | null,"id": number,"motivo": string,"sesion_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cierre_id": number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"motivo": string,"sesion_id": number,"updated_at"?: string
                  }
                  Update: {
                    "cierre_id"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"motivo"?: string,"sesion_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reapertura_caja_cierre_id_fkey"
      columns: ["cierre_id"]
isOneToOne: true
      referencedRelation: "cierre_caja"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reapertura_caja_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"receta_servicio": {
                  Row: {
                    "activo": boolean,"cantidad": number,"created_at": string,"id": number,"insumo_id": number,"servicio_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"cantidad": number,"created_at"?: string,"id"?: never,"insumo_id": number,"servicio_id": number,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"cantidad"?: number,"created_at"?: string,"id"?: never,"insumo_id"?: number,"servicio_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "receta_servicio_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "receta_servicio_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    },{
      foreignKeyName: "receta_servicio_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    }
                  ]
                },"recibo": {
                  Row: {
                    "anulado_at": string | null,"anulado_por": string | null,"created_at": string,"emitido_at": string,"emitido_por": string | null,"id": number,"motivo_anulacion": string | null,"numero": string,"orden_id": number,"proveedor_fiscal": string,"ref_fiscal": string | null,"sesion_id": number,"total": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"created_at"?: string,"emitido_at"?: string,"emitido_por"?: string | null,"id"?: never,"motivo_anulacion"?: string | null,"numero": string,"orden_id": number,"proveedor_fiscal": string,"ref_fiscal"?: string | null,"sesion_id": number,"total": number,"updated_at"?: string
                  }
                  Update: {
                    "anulado_at"?: string | null,"anulado_por"?: string | null,"created_at"?: string,"emitido_at"?: string,"emitido_por"?: string | null,"id"?: never,"motivo_anulacion"?: string | null,"numero"?: string,"orden_id"?: number,"proveedor_fiscal"?: string,"ref_fiscal"?: string | null,"sesion_id"?: number,"total"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recibo_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recibo_sesion_id_fkey"
      columns: ["sesion_id"]
isOneToOne: false
      referencedRelation: "sesion_caja"
      referencedColumns: ["id"]
    }
                  ]
                },"respaldo_ejecucion": {
                  Row: {
                    "detalle": string | null,"fin": string | null,"id": number,"inicio": string,"resultado": string,"tamano_bytes": number | null,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "detalle"?: string | null,"fin"?: string | null,"id"?: never,"inicio"?: string,"resultado"?: string,"tamano_bytes"?: number | null,"tipo": string
                  }
                  Update: {
                    "detalle"?: string | null,"fin"?: string | null,"id"?: never,"inicio"?: string,"resultado"?: string,"tamano_bytes"?: number | null,"tipo"?: string
                  }
                  Relationships: [
                    
                  ]
                },"resultado_lab": {
                  Row: {
                    "bandera": string | null,"correccion_id": number | null,"created_at": string,"critico": string | null,"critico_alto": number | null,"critico_bajo": number | null,"equipo": string | null,"estudio_id": number,"fuera_rango": boolean | null,"id": number,"ingresado_at": string,"ingresado_por": string | null,"nombre": string,"operador": string | null,"origen": string,"paciente_edad_meses": number | null,"paciente_sexo": string | null,"parametro_id": number,"rango_maximo": number | null,"rango_minimo": number | null,"rango_texto": string | null,"unidad": string | null,"updated_at": string,"valor": string | null,"valor_numerico": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "bandera"?: string | null,"correccion_id"?: number | null,"created_at"?: string,"critico"?: string | null,"critico_alto"?: number | null,"critico_bajo"?: number | null,"equipo"?: string | null,"estudio_id": number,"fuera_rango"?: boolean | null,"id"?: never,"ingresado_at"?: string,"ingresado_por"?: string | null,"nombre": string,"operador"?: string | null,"origen"?: string,"paciente_edad_meses"?: number | null,"paciente_sexo"?: string | null,"parametro_id": number,"rango_maximo"?: number | null,"rango_minimo"?: number | null,"rango_texto"?: string | null,"unidad"?: string | null,"updated_at"?: string,"valor"?: string | null,"valor_numerico"?: number | null
                  }
                  Update: {
                    "bandera"?: string | null,"correccion_id"?: number | null,"created_at"?: string,"critico"?: string | null,"critico_alto"?: number | null,"critico_bajo"?: number | null,"equipo"?: string | null,"estudio_id"?: number,"fuera_rango"?: boolean | null,"id"?: never,"ingresado_at"?: string,"ingresado_por"?: string | null,"nombre"?: string,"operador"?: string | null,"origen"?: string,"paciente_edad_meses"?: number | null,"paciente_sexo"?: string | null,"parametro_id"?: number,"rango_maximo"?: number | null,"rango_minimo"?: number | null,"rango_texto"?: string | null,"unidad"?: string | null,"updated_at"?: string,"valor"?: string | null,"valor_numerico"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "resultado_lab_correccion_fkey"
      columns: ["correccion_id","estudio_id"]
isOneToOne: false
      referencedRelation: "correccion_informe"
      referencedColumns: ["id","estudio_id"]
    },{
      foreignKeyName: "resultado_lab_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resultado_lab_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resultado_lab_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resultado_lab_parametro_id_fkey"
      columns: ["parametro_id"]
isOneToOne: false
      referencedRelation: "parametro_lab"
      referencedColumns: ["id"]
    }
                  ]
                },"resumen_diario": {
                  Row: {
                    "created_at": string,"datos": NonNullable<Json>,"fecha": string,"generado_at": string,"huella": string,"origen": string,"programado_at": string | null,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"datos": NonNullable<Json>,"fecha": string,"generado_at"?: string,"huella": string,"origen": string,"programado_at"?: string | null,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"datos"?: NonNullable<Json>,"fecha"?: string,"generado_at"?: string,"huella"?: string,"origen"?: string,"programado_at"?: string | null,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    
                  ]
                },"servicio": {
                  Row: {
                    "activo": boolean,"area": string,"codigo": string,"created_at": string,"horas_estimadas": number,"id": number,"nombre": string,"precio": number,"tiempo_entrega": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"area": string,"codigo": string,"created_at"?: string,"horas_estimadas": number,"id"?: never,"nombre": string,"precio": number,"tiempo_entrega"?: string,"updated_at"?: string
                  }
                  Update: {
                    "activo"?: boolean,"area"?: string,"codigo"?: string,"created_at"?: string,"horas_estimadas"?: number,"id"?: never,"nombre"?: string,"precio"?: number,"tiempo_entrega"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "servicio_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                },"sesion_caja": {
                  Row: {
                    "abierta_at": string,"cajero_id": string,"cerrada_at": string | null,"cerrada_por": string | null,"created_at": string,"estado": string,"fondo_inicial": number,"id": number,"jornada": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "abierta_at"?: string,"cajero_id": string,"cerrada_at"?: string | null,"cerrada_por"?: string | null,"created_at"?: string,"estado"?: string,"fondo_inicial": number,"id"?: never,"jornada": string,"updated_at"?: string
                  }
                  Update: {
                    "abierta_at"?: string,"cajero_id"?: string,"cerrada_at"?: string | null,"cerrada_por"?: string | null,"created_at"?: string,"estado"?: string,"fondo_inicial"?: number,"id"?: never,"jornada"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "sesion_caja_cajero_id_fkey"
      columns: ["cajero_id"]
isOneToOne: false
      referencedRelation: "perfil_usuario"
      referencedColumns: ["id"]
    }
                  ]
                },"suscripcion_resumen_diario": {
                  Row: {
                    "activo": boolean,"created_at": string,"updated_at": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activo"?: boolean,"created_at"?: string,"updated_at"?: string,"usuario_id": string
                  }
                  Update: {
                    "activo"?: boolean,"created_at"?: string,"updated_at"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suscripcion_resumen_diario_usuario_id_fkey"
      columns: ["usuario_id"]
isOneToOne: true
      referencedRelation: "perfil_usuario"
      referencedColumns: ["id"]
    }
                  ]
                },"turno": {
                  Row: {
                    "area": string,"codigo": string,"created_at": string,"fecha": string,"id": number,"llamado_at": string | null,"llamado_por": string | null,"llamados": number,"no_se_presento_at": string | null,"no_se_presento_por": string | null,"numero": number,"orden_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"codigo": string,"created_at"?: string,"fecha": string,"id"?: never,"llamado_at"?: string | null,"llamado_por"?: string | null,"llamados"?: number,"no_se_presento_at"?: string | null,"no_se_presento_por"?: string | null,"numero": number,"orden_id": number
                  }
                  Update: {
                    "area"?: string,"codigo"?: string,"created_at"?: string,"fecha"?: string,"id"?: never,"llamado_at"?: string | null,"llamado_por"?: string | null,"llamados"?: number,"no_se_presento_at"?: string | null,"no_se_presento_por"?: string | null,"numero"?: number,"orden_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "turno_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "turno_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    }
                  ]
                },"turno_llamado": {
                  Row: {
                    "area": string,"id": number,"llamado_at": string,"llamado_por": string,"turno_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "area": string,"id"?: never,"llamado_at"?: string,"llamado_por": string,"turno_id": number
                  }
                  Update: {
                    "area"?: string,"id"?: never,"llamado_at"?: string,"llamado_por"?: string,"turno_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "turno_llamado_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "turno_llamado_turno_id_fkey"
      columns: ["turno_id"]
isOneToOne: false
      referencedRelation: "turno"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "turno_llamado_turno_id_fkey"
      columns: ["turno_id"]
isOneToOne: false
      referencedRelation: "turno_dia"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "bandeja_estudio": {
                  Row: {
                    "area": string,"atrasado": boolean | null,"created_at": string,"estado": string,"estado_pago": string,"fecha": string,"fecha_compromiso": string,"id": number,"iniciado_at": string | null,"orden_codigo": string,"orden_id": number,"paciente_apellidos": string,"paciente_edad": string | null,"paciente_id": number,"paciente_identificacion": string,"paciente_nombres": string,"paciente_sexo": string,"servicio": string,"servicio_id": number,"tiempo_entrega": string,"turno": string | null,"validado_at": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "estudio_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "estudio_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estudio_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    }
                  ]
                },"estudio_atrasado": {
                  Row: {
                    "area": string,"atrasado": boolean | null,"created_at": string,"estado": string,"estado_pago": string,"fecha": string,"fecha_compromiso": string,"id": number,"iniciado_at": string | null,"orden_codigo": string,"orden_id": number,"paciente_apellidos": string,"paciente_edad": string | null,"paciente_id": number,"paciente_identificacion": string,"paciente_nombres": string,"paciente_sexo": string,"servicio": string,"servicio_id": number,"tiempo_entrega": string,"turno": string | null,"validado_at": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "estudio_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "estudio_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estudio_servicio_id_fkey"
      columns: ["servicio_id"]
isOneToOne: false
      referencedRelation: "servicio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    }
                  ]
                },"paciente_basico": {
                  Row: {
                    "apellidos": string,"edad": string | null,"fecha_nacimiento": string,"id": number,"identificacion": string,"nombres": string,"sexo": string,"tipo_identificacion": string
                  }
                  ComputedFields: never
                  Insert: {
                           "apellidos"?: string | null,"edad"?: never,"fecha_nacimiento"?: string | null,"id"?: number | null,"identificacion"?: string | null,"nombres"?: string | null,"sexo"?: string | null,"tipo_identificacion"?: string | null
                         }
                        Update: {
                           "apellidos"?: string | null,"edad"?: never,"fecha_nacimiento"?: string | null,"id"?: number | null,"identificacion"?: string | null,"nombres"?: string | null,"sexo"?: string | null,"tipo_identificacion"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"turno_dia": {
                  Row: {
                    "area": string,"con_cita": boolean | null,"estado": string | null,"estado_pago": string,"estudios": number | null,"estudios_anulados": number | null,"fecha": string,"hora": string,"id": number,"llamado_at": string | null,"llamados": number,"no_se_presento_at": string | null,"numero": number,"orden_codigo": string,"orden_id": number,"paciente_apellidos": string,"paciente_id": number,"paciente_identificacion": string,"paciente_nombres": string,"servicios": (string)[] | null,"turno": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "orden_paciente_id_fkey"
      columns: ["paciente_id"]
isOneToOne: false
      referencedRelation: "paciente_basico"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "turno_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "turno_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    }
                  ]
                },"v_consumo_estudio": {
                  Row: {
                    "cantidad_consumida": number | null,"cantidad_merma": number | null,"estudio_id": number | null,"insumo_codigo": string,"insumo_id": number,"insumo_nombre": string,"orden_id": number,"unidad": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "estudio_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "movimiento_inventario_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    }
                  ]
                },"v_faltante_consumo": {
                  Row: {
                    "area": string,"cantidad": number,"cantidad_requerida": number,"causa": string,"created_at": string,"estudio_id": number,"faltante_id": number,"insumo_codigo": string,"insumo_id": number,"insumo_nombre": string,"nota_resolucion": string | null,"orden_codigo": string,"orden_id": number,"resuelto": boolean,"resuelto_at": string | null,"servicio_nombre": string,"unidad": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "estudio_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "estudio_orden_id_fkey"
      columns: ["orden_id"]
isOneToOne: false
      referencedRelation: "orden"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "bandeja_estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_estudio_id_fkey"
      columns: ["estudio_id"]
isOneToOne: false
      referencedRelation: "estudio_atrasado"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "faltante_consumo_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    }
                  ]
                },"v_lista_reposicion": {
                  Row: {
                    "area": string | null,"categoria": string,"codigo": string,"created_at": string,"estado": string,"faltante": number | null,"id": number,"insumo_id": number,"nombre": string,"pedido_at": string | null,"pedido_por": string | null,"recibido_at": string | null,"recibido_movimiento_id": number | null,"stock_actual": number | null,"stock_detectado": number,"stock_minimo_actual": number,"stock_minimo_detectado": number,"unidad": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "insumo_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "lista_reposicion_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lista_reposicion_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    },{
      foreignKeyName: "lista_reposicion_recibido_movimiento_id_fkey"
      columns: ["recibido_movimiento_id"]
isOneToOne: false
      referencedRelation: "movimiento_inventario"
      referencedColumns: ["id"]
    }
                  ]
                },"v_lote_semaforo": {
                  Row: {
                    "area": string | null,"cantidad_disponible": number,"categoria": string,"dias_para_vencer": number | null,"fecha_caducidad": string | null,"icono": string | null,"insumo_codigo": string,"insumo_id": number,"insumo_nombre": string,"lote_id": number,"numero_lote": string,"semaforo": string | null,"unidad": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "insumo_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    },{
      foreignKeyName: "lote_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "insumo"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lote_insumo_id_fkey"
      columns: ["insumo_id"]
isOneToOne: false
      referencedRelation: "v_stock_insumo"
      referencedColumns: ["insumo_id"]
    }
                  ]
                },"v_stock_insumo": {
                  Row: {
                    "activo": boolean,"area": string | null,"bajo_minimo": boolean | null,"categoria": string,"codigo": string,"controla_caducidad": boolean,"icono_proximo": string | null,"insumo_id": number,"lotes_con_stock": number | null,"nombre": string,"proxima_caducidad": string | null,"semaforo_proximo": string | null,"stock_minimo": number,"stock_total": number | null,"stock_utilizable": number | null,"unidad": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "insumo_area_fkey"
      columns: ["area"]
isOneToOne: false
      referencedRelation: "area"
      referencedColumns: ["codigo"]
    }
                  ]
                }
          }
          Functions: {
            "abrir_caja":
{ Args: { "p_fondo_inicial": number }; Returns: Json
                           },
"abrir_enlace_resultado":
{ Args: { "p_fecha_nacimiento": string,"p_token": string }; Returns: Json
                           },
"acceder_archivo_estudio":
{ Args: { "p_archivo_id": number }; Returns: Json
                           },
"actualizar_datos_centro":
{ Args: { "p_correo"?: string,"p_direccion"?: string,"p_logo_ruta"?: string,"p_nombre_comercial": string,"p_razon_social"?: string,"p_ruc"?: string,"p_telefonos"?: string }; Returns: Json
                           },
"actualizar_medico":
{ Args: { "p_activo"?: boolean,"p_especialidad"?: string,"p_id": number,"p_institucion"?: string,"p_nombres": string,"p_telefono"?: string }; Returns: Json
                           },
"adjuntos_orden_huerfanos":
{ Args: { "p_limite"?: number,"p_umbral"?: string }; Returns: string[]
                           },
"agendar_cita":
{ Args: { "p_area": string,"p_fecha": string,"p_forzar"?: boolean,"p_hora": string,"p_motivo"?: string,"p_nombre"?: string,"p_nota"?: string,"p_paciente_id"?: number,"p_servicio_id": number,"p_telefono"?: string }; Returns: number
                           },
"anular_egreso":
{ Args: { "p_egreso_id": number,"p_motivo": string }; Returns: Json
                           },
"anular_ingreso_extraordinario":
{ Args: { "p_ingreso_id": number,"p_motivo": string }; Returns: Json
                           },
"anular_orden":
{ Args: { "p_motivo": string,"p_orden_id": number }; Returns: Json
                           } |
{ Args: { "p_insumos_usados": Json,"p_motivo": string,"p_orden_id": number }; Returns: Json
                           },
"anunciar_cambio_acceso":
{ Args: { "p_clave": boolean,"p_correo": boolean,"p_id": string }; Returns: undefined
                           },
"aplicar_descuento":
{ Args: { "p_descuento": number,"p_motivo"?: string,"p_orden_id": number }; Returns: Json
                           },
"autorizar_descuento":
{ Args: { "p_descuento": number,"p_motivo": string,"p_para_usuario": string }; Returns: Json
                           },
"autorizar_lote_rojo":
{ Args: { "p_lote_id": number,"p_motivo": string }; Returns: Json
                           },
"buscar_medicos":
{ Args: { "p_incluir_inactivos"?: boolean,"p_limite"?: number,"p_texto"?: string }; Returns: {
              "activo": boolean,"especialidad": string,"id": number,"institucion": string,"nombres": string,"ordenes": number,"telefono": string
            }[]
                           },
"buscar_pacientes":
{ Args: { "p_limite"?: number,"p_texto": string }; Returns: {
              "apellidos": string,
"busqueda": string | null,
"correo": string | null,
"created_at": string,
"created_by": string | null,
"direccion": string | null,
"fecha_nacimiento": string,
"id": number,
"identificacion": string,
"nombres": string,
"representante": string | null,
"sexo": string,
"telefono": string,
"tipo_identificacion": string,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "paciente"
        isOneToOne: false
        isSetofReturn: true
      } },
"caja_actual":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"cambiar_estado":
{ Args: { "p_estado": string,"p_estudio_id": number }; Returns: Json
                           },
"cambiar_estado_cita":
{ Args: { "p_cita_id": number,"p_estado": string,"p_motivo"?: string }; Returns: string
                           },
"cerrar_caja":
{ Args: { "p_conteo": Json,"p_observacion"?: string,"p_sesion_id": number }; Returns: Json
                           },
"configurar_hora_resumen_diario":
{ Args: { "p_hora": string }; Returns: Json
                           },
"correo_en_uso":
{ Args: { "p_correo": string,"p_id": string }; Returns: boolean
                           },
"correos_usuarios":
{ Args: Record<PropertyKey, never>; Returns: {
              "correo": string,"id": string
            }[]
                           },
"costo_consumo":
{ Args: { "p_desde": string,"p_hasta": string }; Returns: Json
                           },
"crear_enlace_resultado":
{ Args: { "p_orden_id": number }; Returns: Json
                           },
"crear_medico":
{ Args: { "p_especialidad"?: string,"p_institucion"?: string,"p_nombres": string,"p_telefono"?: string }; Returns: Json
                           },
"crear_orden":
{ Args: { "p_adjunto_orden"?: string,"p_autorizacion_descuento"?: string,"p_medico_id"?: number,"p_medico_solicitante"?: string,"p_origen"?: string,"p_paciente_id": number,"p_servicios": (number)[] }; Returns: Json
                           },
"crear_orden_de_cita":
{ Args: { "p_cita_id": number,"p_paciente_id"?: number }; Returns: Json
                           },
"cuadre_caja":
{ Args: { "p_sesion_id": number }; Returns: Json
                           },
"cupos_agenda":
{ Args: { "p_area": string,"p_fecha": string }; Returns: {
              "bloqueado": boolean,"citas": number,"duracion_min": number,"hora": string,"motivo_bloqueo": string
            }[]
                           },
"datos_centro":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"definir_pin":
{ Args: { "p_pin": string }; Returns: undefined
                           },
"descargar_resultado":
{ Args: { "p_archivo_id"?: number,"p_estudio_id": number,"p_fecha_nacimiento": string,"p_token": string }; Returns: Json
                           },
"descartar_correccion":
{ Args: { "p_estudio_id": number }; Returns: Json
                           },
"descartar_correccion_informe":
{ Args: { "p_estudio_id": number }; Returns: Json
                           },
"deshacer_no_se_presento":
{ Args: { "p_turno_id": number }; Returns: Json
                           },
"edad":
{ Args: { "p": Omit<Database["public"]['Tables']["paciente"]['Row'], Database["public"]['Tables']["paciente"]['ComputedFields']> }; Returns: string
                           },
"eliminar_usuario":
{ Args: { "p_id": string,"p_solo_revisar"?: boolean }; Returns: Json
                           },
"estado_enlace_resultado":
{ Args: { "p_token": string }; Returns: Json
                           },
"estado_pin":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"estado_respaldo":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"estado_resultados":
{ Args: { "p_desde": string,"p_hasta": string }; Returns: Json
                           },
"eventos_cambio_usuario":
{ Args: { "p_desde"?: string,"p_limite"?: number }; Returns: {
              "dispositivo": string,"evento": string,"fecha": string,"id": number,"usuario": string,"usuario_id": string
            }[]
                           },
"expandir_perfil_examen":
{ Args: { "p_perfil_id": number }; Returns: Json
                           },
"firmar_correccion":
{ Args: { "p_estudio_id": number,"p_medio"?: string,"p_notificado_a"?: string,"p_notificado_at"?: string }; Returns: Json
                           },
"firmar_correccion_informe":
{ Args: { "p_estudio_id": number }; Returns: Json
                           },
"fusionar_medicos":
{ Args: { "p_destino_id": number,"p_motivo": string,"p_origen_id": number }; Returns: Json
                           },
"generar_resumen_diario":
{ Args: { "p_fecha"?: string }; Returns: Json
                           },
"guardar_bloqueo_agenda":
{ Args: { "p_activo"?: boolean,"p_area": string,"p_fecha": string,"p_hora_fin": string,"p_hora_inicio": string,"p_id": number,"p_motivo": string }; Returns: number
                           },
"guardar_horario_agenda":
{ Args: { "p_activo"?: boolean,"p_area": string,"p_dia_semana": number,"p_duracion_min": number,"p_hora_fin": string,"p_hora_inicio": string,"p_id": number }; Returns: number
                           },
"guardar_informe_imagen":
{ Args: { "p_conclusion": string,"p_estudio_id": number,"p_plantilla_id": number,"p_secciones": Json,"p_titulo": string }; Returns: Json
                           },
"guardar_perfil_examen":
{ Args: { "p_activo"?: boolean,"p_id": number,"p_nombre": string,"p_servicios": (number)[] }; Returns: Json
                           },
"guardar_resultados":
{ Args: { "p_estudio_id": number,"p_resultados": Json }; Returns: Json
                           },
"historial_paciente":
{ Args: { "p_area"?: string,"p_desde"?: string,"p_hasta"?: string,"p_paciente_id": number }; Returns: Json
                           },
"importar_excel":
{ Args: { "p_aplicar"?: boolean,"p_archivo"?: string,"p_filas": Json,"p_tipo": string }; Returns: Json
                           },
"informe_imagen_estudio":
{ Args: { "p_estudio_id": number,"p_version"?: number }; Returns: Json
                           },
"ingresar_lote":
{ Args: { "p_cantidad": number,"p_fecha_caducidad"?: string,"p_insumo_id": number,"p_motivo"?: string,"p_numero_lote"?: string,"p_proveedor_id": number }; Returns: Json
                           },
"iniciar_correccion":
{ Args: { "p_estudio_id": number,"p_motivo": string }; Returns: Json
                           },
"iniciar_correccion_informe":
{ Args: { "p_estudio_id": number,"p_motivo": string }; Returns: Json
                           },
"llamar_turno":
{ Args: { "p_turno_id": number }; Returns: Json
                           },
"marcar_no_se_presento":
{ Args: { "p_turno_id": number }; Returns: Json
                           },
"marcar_reposicion_pedida":
{ Args: { "p_id": number }; Returns: Json
                           },
"mi_resumen_diario":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"olvidar_dispositivo":
{ Args: { "p_dispositivo": string }; Returns: undefined
                           },
"ordenes_paciente":
{ Args: { "p_limite"?: number,"p_paciente_id": number }; Returns: Json
                           },
"panel_negocio":
{ Args: { "p_desde": string,"p_hasta": string }; Returns: Json
                           },
"quitar_pin":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"reabrir_caja":
{ Args: { "p_motivo": string,"p_sesion_id": number }; Returns: Json
                           },
"registrar_archivo_estudio":
{ Args: { "p_estudio_id": number,"p_nombre_original": string,"p_ruta": string }; Returns: Json
                           },
"registrar_costo_insumo":
{ Args: { "p_costo_unitario": number,"p_insumo_id": number,"p_nota"?: string,"p_vigente_desde"?: string }; Returns: Json
                           },
"registrar_dispositivo":
{ Args: { "p_dispositivo": string }; Returns: Json
                           },
"registrar_egreso":
{ Args: { "p_categoria": string,"p_comprobante"?: string,"p_concepto": string,"p_fecha_pago"?: string,"p_forma_pago"?: string,"p_monto": number,"p_proveedor_id"?: number,"p_ruc"?: string }; Returns: Json
                           },
"registrar_exportacion":
{ Args: { "p_desde"?: string,"p_detalle"?: string,"p_hasta"?: string,"p_reporte": string }; Returns: number
                           },
"registrar_ingreso_extraordinario":
{ Args: { "p_concepto": string,"p_fecha"?: string,"p_forma_pago"?: string,"p_monto": number,"p_referencia"?: string }; Returns: Json
                           },
"registrar_pagos":
{ Args: { "p_orden_id": number,"p_pagos": Json }; Returns: Json
                           },
"reporte_medicos":
{ Args: { "p_desde": string,"p_hasta": string }; Returns: {
              "especialidad": string,"estudios": number,"estudios_den": number,"estudios_eco": number,"estudios_lab": number,"estudios_rx": number,"ingresos": number,"ingresos_den": number,"ingresos_eco": number,"ingresos_lab": number,"ingresos_rx": number,"institucion": string,"medico_id": number,"nombres": string,"ordenes": number
            }[]
                           },
"resolver_faltante":
{ Args: { "p_faltante_id": number,"p_nota": string }; Returns: Json
                           },
"resultados_estudio":
{ Args: { "p_estudio_id": number,"p_version"?: number }; Returns: Json
                           },
"resultados_previos":
{ Args: { "p_estudio_id": number,"p_limite"?: number }; Returns: Json
                           },
"resumen_diario":
{ Args: { "p_fecha"?: string }; Returns: Json
                           },
"resumen_valores_criticos_hoy":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"retirar_anuncio_cambio_acceso":
{ Args: { "p_id": string }; Returns: undefined
                           },
"revisar_lista_reposicion":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"revocar_sesiones_usuario":
{ Args: { "p_id": string }; Returns: undefined
                           },
"sala_llamados":
{ Args: Record<PropertyKey, never>; Returns: {
              "area": string,"codigo": string,"llamado_at": string
            }[]
                           },
"salida_manual":
{ Args: { "p_cantidad": number,"p_lote_id": number,"p_motivo": string,"p_tipo"?: string }; Returns: Json
                           },
"suscribir_resumen_diario":
{ Args: { "p_activo": boolean }; Returns: Json
                           },
"tendencia_lab_paciente":
{ Args: { "p_limite"?: number,"p_paciente_id": number }; Returns: Json
                           },
"usuarios_cambio_rapido":
{ Args: { "p_dispositivo": string }; Returns: Json
                           },
"validar_estudio":
{ Args: { "p_estudio_id": number,"p_medio"?: string,"p_notificado_a"?: string,"p_notificado_at"?: string }; Returns: Json
                           },
"valores_criticos_hoy":
{ Args: Record<PropertyKey, never>; Returns: {
              "critico": string,"critico_alto": number,"critico_bajo": number,"estado": string,"estudio_id": number,"ingresado_at": string,"medio": string,"notificado_a": string,"notificado_at": string,"orden_codigo": string,"paciente_nombre": string,"parametro": string,"servicio": string,"unidad": string,"validado_at": string,"valor": string
            }[]
                           },
"verificar_pin_cambio":
{ Args: { "p_dispositivo": string,"p_pin": string,"p_usuario_id": string }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
