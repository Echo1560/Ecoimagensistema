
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
                }
          }
          Views: {
            "paciente_basico": {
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
                }
          }
          Functions: {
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
"edad":
{ Args: { "p": Omit<Database["public"]['Tables']["paciente"]['Row'], Database["public"]['Tables']["paciente"]['ComputedFields']> }; Returns: string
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
