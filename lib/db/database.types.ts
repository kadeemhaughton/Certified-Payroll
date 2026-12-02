export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      ai_runs: {
        Row: {
          accepted: boolean | null
          confidence: number | null
          created_at: string
          feature: string
          firm_client_id: string | null
          id: string
          input_ref: string | null
          model: string | null
          output_json: Json | null
          provider: string | null
          reviewed_by: string | null
        }
        ComputedFields: never
        Insert: {
          accepted?: boolean | null
          confidence?: number | null
          created_at?: string
          feature: string
          firm_client_id?: string | null
          id?: string
          input_ref?: string | null
          model?: string | null
          output_json?: Json | null
          provider?: string | null
          reviewed_by?: string | null
        }
        Update: {
          accepted?: boolean | null
          confidence?: number | null
          created_at?: string
          feature?: string
          firm_client_id?: string | null
          id?: string
          input_ref?: string | null
          model?: string | null
          output_json?: Json | null
          provider?: string | null
          reviewed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_runs_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          after_json: Json | null
          at: string
          before_json: Json | null
          entity: string
          entity_id: string | null
          firm_client_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          entity: string
          entity_id?: string | null
          firm_client_id?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor?: string | null
          after_json?: Json | null
          at?: string
          before_json?: Json | null
          entity?: string
          entity_id?: string | null
          firm_client_id?: string | null
          id?: string
        }
        Relationships: []
      }
      audit_requests: {
        Row: {
          created_at: string
          due_on: string | null
          firm_client_id: string
          from_party: string | null
          id: string
          project_id: string | null
          received_on: string | null
          request_text: string | null
          response_path: string | null
          status: Database["public"]["Enums"]["audit_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          due_on?: string | null
          firm_client_id: string
          from_party?: string | null
          id?: string
          project_id?: string | null
          received_on?: string | null
          request_text?: string | null
          response_path?: string | null
          status?: Database["public"]["Enums"]["audit_status"]
        }
        Update: {
          created_at?: string
          due_on?: string | null
          firm_client_id?: string
          from_party?: string | null
          id?: string
          project_id?: string | null
          received_on?: string | null
          request_text?: string | null
          response_path?: string | null
          status?: Database["public"]["Enums"]["audit_status"]
        }
        Relationships: [
          {
            foreignKeyName: "audit_requests_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "audit_requests_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      cpr_exports: {
        Row: {
          created_at: string
          format: Database["public"]["Enums"]["export_format"]
          id: string
          payroll_id: string
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          format: Database["public"]["Enums"]["export_format"]
          id?: string
          payroll_id: string
          storage_path?: string | null
        }
        Update: {
          created_at?: string
          format?: Database["public"]["Enums"]["export_format"]
          id?: string
          payroll_id?: string
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cpr_exports_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: false
            referencedRelation: "payrolls"
            referencedColumns: ["id"]
          },
        ]
      }
      determinations: {
        Row: {
          base_rate_cents: number
          classification: string
          content_hash: string | null
          county: string
          craft: string
          created_at: string
          det_code: string | null
          effective_on: string
          expires_on: string | null
          fringe_rate_cents: number
          id: string
          ot_rule_json: Json | null
          parsed_by: string | null
          predetermined_increases_json: Json | null
          source_url: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          base_rate_cents: number
          classification: string
          content_hash?: string | null
          county: string
          craft: string
          created_at?: string
          det_code?: string | null
          effective_on: string
          expires_on?: string | null
          fringe_rate_cents: number
          id?: string
          ot_rule_json?: Json | null
          parsed_by?: string | null
          predetermined_increases_json?: Json | null
          source_url?: string | null
          version?: number
        }
        Update: {
          base_rate_cents?: number
          classification?: string
          content_hash?: string | null
          county?: string
          craft?: string
          created_at?: string
          det_code?: string | null
          effective_on?: string
          expires_on?: string | null
          fringe_rate_cents?: number
          id?: string
          ot_rule_json?: Json | null
          parsed_by?: string | null
          predetermined_increases_json?: Json | null
          source_url?: string | null
          version?: number
        }
        Relationships: []
      }
      firm_clients: {
        Row: {
          created_at: string
          id: string
          name: string
          pwcr_number: string | null
          qbo_realm_id: string | null
          type: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          pwcr_number?: string | null
          qbo_realm_id?: string | null
          type?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          pwcr_number?: string | null
          qbo_realm_id?: string | null
          type?: string | null
        }
        Relationships: []
      }
      payroll_lines: {
        Row: {
          classification: string
          computed_json: Json | null
          created_at: string
          determination_id: string | null
          hours_by_day_json: NonNullable<Json>
          id: string
          payroll_id: string
          worker_id: string | null
        }
        ComputedFields: never
        Insert: {
          classification: string
          computed_json?: Json | null
          created_at?: string
          determination_id?: string | null
          hours_by_day_json: NonNullable<Json>
          id?: string
          payroll_id: string
          worker_id?: string | null
        }
        Update: {
          classification?: string
          computed_json?: Json | null
          created_at?: string
          determination_id?: string | null
          hours_by_day_json?: NonNullable<Json>
          id?: string
          payroll_id?: string
          worker_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payroll_lines_determination_id_fkey"
            columns: ["determination_id"]
            isOneToOne: false
            referencedRelation: "determinations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_payroll_id_fkey"
            columns: ["payroll_id"]
            isOneToOne: false
            referencedRelation: "payrolls"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_lines_worker_id_fkey"
            columns: ["worker_id"]
            isOneToOne: false
            referencedRelation: "workers"
            referencedColumns: ["id"]
          },
        ]
      }
      payrolls: {
        Row: {
          certified_at: string | null
          certified_by: string | null
          computed_json: Json | null
          created_at: string
          id: string
          payroll_number: number
          project_id: string
          status: Database["public"]["Enums"]["payroll_status"]
          week_ending: string
        }
        ComputedFields: never
        Insert: {
          certified_at?: string | null
          certified_by?: string | null
          computed_json?: Json | null
          created_at?: string
          id?: string
          payroll_number: number
          project_id: string
          status?: Database["public"]["Enums"]["payroll_status"]
          week_ending: string
        }
        Update: {
          certified_at?: string | null
          certified_by?: string | null
          computed_json?: Json | null
          created_at?: string
          id?: string
          payroll_number?: number
          project_id?: string
          status?: Database["public"]["Enums"]["payroll_status"]
          week_ending?: string
        }
        Relationships: [
          {
            foreignKeyName: "payrolls_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          awarding_body: string | null
          bid_advertised_on: string | null
          county: string | null
          created_at: string
          dir_project_id: string | null
          firm_client_id: string
          id: string
          name: string
          status: Database["public"]["Enums"]["project_status"]
        }
        ComputedFields: never
        Insert: {
          awarding_body?: string | null
          bid_advertised_on?: string | null
          county?: string | null
          created_at?: string
          dir_project_id?: string | null
          firm_client_id: string
          id?: string
          name: string
          status?: Database["public"]["Enums"]["project_status"]
        }
        Update: {
          awarding_body?: string | null
          bid_advertised_on?: string | null
          county?: string | null
          created_at?: string
          dir_project_id?: string | null
          firm_client_id?: string
          id?: string
          name?: string
          status?: Database["public"]["Enums"]["project_status"]
        }
        Relationships: [
          {
            foreignKeyName: "projects_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      qbo_connections: {
        Row: {
          access_token_enc: string | null
          expires_at: string | null
          firm_client_id: string
          realm_id: string | null
          refresh_token_enc: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token_enc?: string | null
          expires_at?: string | null
          firm_client_id: string
          realm_id?: string | null
          refresh_token_enc?: string | null
          updated_at?: string
        }
        Update: {
          access_token_enc?: string | null
          expires_at?: string | null
          firm_client_id?: string
          realm_id?: string | null
          refresh_token_enc?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "qbo_connections_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: true
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      rules: {
        Row: {
          created_at: string
          description: string | null
          effective_on: string
          id: string
          key: string
          params_json: Json | null
          source: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          effective_on: string
          id?: string
          key: string
          params_json?: Json | null
          source?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          effective_on?: string
          id?: string
          key?: string
          params_json?: Json | null
          source?: string | null
          version?: number
        }
        Relationships: []
      }
      user_firm_clients: {
        Row: {
          created_at: string
          firm_client_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          firm_client_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          firm_client_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_firm_clients_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
      user_profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          role: Database["public"]["Enums"]["user_role"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          role?: Database["public"]["Enums"]["user_role"]
        }
        Relationships: []
      }
      workers: {
        Row: {
          created_at: string
          default_classification: string | null
          firm_client_id: string
          id: string
          name: string
          ssn_last4: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_classification?: string | null
          firm_client_id: string
          id?: string
          name: string
          ssn_last4?: string | null
        }
        Update: {
          created_at?: string
          default_classification?: string | null
          firm_client_id?: string
          id?: string
          name?: string
          ssn_last4?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "workers_firm_client_id_fkey"
            columns: ["firm_client_id"]
            isOneToOne: false
            referencedRelation: "firm_clients"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      app_has_client: { Args: { fc: string }; Returns: boolean }
      app_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      app_user_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      certify_payroll: {
        Args: { p_computed: Json; p_payroll_id: string }
        Returns: {
          certified_at: string | null
          certified_by: string | null
          computed_json: Json | null
          created_at: string
          id: string
          payroll_number: number
          project_id: string
          status: Database["public"]["Enums"]["payroll_status"]
          week_ending: string
        }
        SetofOptions: {
          from: "*"
          to: "payrolls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      log_compliance_event: {
        Args: {
          p_action: string
          p_after: Json
          p_entity: string
          p_entity_id: string
          p_firm_client_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      audit_status: "open" | "closed"
      export_format: "lcptracker_csv" | "dir_ecpr_xml" | "wh347"
      payroll_status: "draft" | "certified" | "lcp_review" | "filed"
      project_status: "active" | "flag" | "closeout" | "archived"
      user_role: "offshore_preparer" | "onshore_approver" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      audit_status: ["open", "closed"],
      export_format: ["lcptracker_csv", "dir_ecpr_xml", "wh347"],
      payroll_status: ["draft", "certified", "lcp_review", "filed"],
      project_status: ["active", "flag", "closeout", "archived"],
      user_role: ["offshore_preparer", "onshore_approver", "admin"],
    },
  },
} as const
