export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      chain_items: {
        Row: {
          chain_id: string;
          position: number;
          task_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          chain_id: string;
          position: number;
          task_id: string;
          user_id: string;
        };
        Update: {
          chain_id?: string;
          position?: number;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chain_items_user_id_chain_id_fkey";
            columns: ["user_id", "chain_id"];
            isOneToOne: false;
            referencedRelation: "task_chains";
            referencedColumns: ["user_id", "id"];
          },
          {
            foreignKeyName: "chain_items_user_id_task_id_fkey";
            columns: ["user_id", "task_id"];
            isOneToOne: true;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
      day_capacity: {
        Row: {
          day: string;
          minutes: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          day: string;
          minutes: number;
          user_id: string;
        };
        Update: {
          day?: string;
          minutes?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      export_chunks: {
        Row: {
          content: string;
          expires_at: string;
          owner_id: string;
          part: number;
          token: string;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          expires_at?: string;
          owner_id: string;
          part: number;
          token: string;
        };
        Update: {
          content?: string;
          expires_at?: string;
          owner_id?: string;
          part?: number;
          token?: string;
        };
        Relationships: [];
      };
      focus_sessions: {
        Row: {
          created_at: string | null;
          duration_seconds: number | null;
          ended_at: string | null;
          goal_seconds: number | null;
          id: string;
          list_id: string | null;
          mode: string;
          note: string | null;
          phase_ends: string | null;
          remaining_seconds: number | null;
          revision: number;
          segments: NonNullable<Json>;
          started_at: string;
          task_id: string | null;
          user_id: string;
          warning_minutes: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string | null;
          duration_seconds?: number | null;
          ended_at?: string | null;
          goal_seconds?: number | null;
          id?: string;
          list_id?: string | null;
          mode?: string;
          note?: string | null;
          phase_ends?: string | null;
          remaining_seconds?: number | null;
          revision?: number;
          segments: NonNullable<Json>;
          started_at?: string;
          task_id?: string | null;
          user_id: string;
          warning_minutes?: number;
        };
        Update: {
          created_at?: string | null;
          duration_seconds?: number | null;
          ended_at?: string | null;
          goal_seconds?: number | null;
          id?: string;
          list_id?: string | null;
          mode?: string;
          note?: string | null;
          phase_ends?: string | null;
          remaining_seconds?: number | null;
          revision?: number;
          segments?: NonNullable<Json>;
          started_at?: string;
          task_id?: string | null;
          user_id?: string;
          warning_minutes?: number;
        };
        Relationships: [
          {
            foreignKeyName: "focus_sessions_list_id_fkey";
            columns: ["user_id", "list_id"];
            isOneToOne: false;
            referencedRelation: "task_lists";
            referencedColumns: ["user_id", "id"];
          },
          {
            foreignKeyName: "focus_sessions_task_id_fkey";
            columns: ["user_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
      profiles: {
        Row: {
          availability: number[];
          created_at: string | null;
          id: string;
          name: string | null;
          notify_overdue: boolean;
          notify_reminders: boolean;
          notify_tz: string | null;
          quiet_end: string | null;
          quiet_start: string | null;
          time_zone: string | null;
          trash_days: number;
          week_start: number;
        };
        ComputedFields: never;
        Insert: {
          availability?: number[];
          created_at?: string | null;
          id: string;
          name?: string | null;
          notify_overdue?: boolean;
          notify_reminders?: boolean;
          notify_tz?: string | null;
          quiet_end?: string | null;
          quiet_start?: string | null;
          time_zone?: string | null;
          trash_days?: number;
          week_start?: number;
        };
        Update: {
          availability?: number[];
          created_at?: string | null;
          id?: string;
          name?: string | null;
          notify_overdue?: boolean;
          notify_reminders?: boolean;
          notify_tz?: string | null;
          quiet_end?: string | null;
          quiet_start?: string | null;
          time_zone?: string | null;
          trash_days?: number;
          week_start?: number;
        };
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string | null;
          endpoint: string;
          id: string;
          p256dh: string;
          user_agent: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          auth: string;
          created_at?: string | null;
          endpoint: string;
          id?: string;
          p256dh: string;
          user_agent?: string | null;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string | null;
          endpoint?: string;
          id?: string;
          p256dh?: string;
          user_agent?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      task_chains: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string | null;
          scheduled_time: string | null;
          updated_at: string;
          user_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string | null;
          scheduled_time?: string | null;
          updated_at?: string;
          user_id: string;
          version?: number;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string | null;
          scheduled_time?: string | null;
          updated_at?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [];
      };
      task_events: {
        Row: {
          id: string;
          kind: string;
          local_day: string;
          metadata: NonNullable<Json>;
          occurred_at: string;
          operation_id: string;
          task_id: string | null;
          user_id: string;
          zone: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          kind: string;
          local_day: string;
          metadata?: NonNullable<Json>;
          occurred_at: string;
          operation_id?: string;
          task_id?: string | null;
          user_id: string;
          zone: string;
        };
        Update: {
          id?: string;
          kind?: string;
          local_day?: string;
          metadata?: NonNullable<Json>;
          occurred_at?: string;
          operation_id?: string;
          task_id?: string | null;
          user_id?: string;
          zone?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_events_user_id_task_id_fkey";
            columns: ["user_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
      task_lists: {
        Row: {
          archived_at: string | null;
          color: string;
          created_at: string | null;
          icon: string;
          id: string;
          name: string;
          position: number;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          color?: string;
          created_at?: string | null;
          icon?: string;
          id?: string;
          name: string;
          position?: number;
          user_id: string;
        };
        Update: {
          archived_at?: string | null;
          color?: string;
          created_at?: string | null;
          icon?: string;
          id?: string;
          name?: string;
          position?: number;
          user_id?: string;
        };
        Relationships: [];
      };
      task_reminders: {
        Row: {
          anchor: string;
          created_at: string | null;
          id: string;
          minutes_before: number | null;
          remind_at: string;
          sent: boolean;
          task_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          anchor?: string;
          created_at?: string | null;
          id?: string;
          minutes_before?: number | null;
          remind_at: string;
          sent?: boolean;
          task_id: string;
          user_id: string;
        };
        Update: {
          anchor?: string;
          created_at?: string | null;
          id?: string;
          minutes_before?: number | null;
          remind_at?: string;
          sent?: boolean;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_reminders_task_id_fkey";
            columns: ["user_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
      tasks: {
        Row: {
          archived_at: string | null;
          chain_name: string | null;
          chain_time: string | null;
          checklist: NonNullable<Json>;
          completed_at: string | null;
          created_at: string | null;
          deleted_at: string | null;
          description: string | null;
          due_date: string | null;
          due_time: string | null;
          estimated_hours: number | null;
          id: string;
          is_important: boolean;
          is_urgent: boolean;
          last_reminded_at: string | null;
          list_id: string | null;
          next_task_id: string | null;
          position: number;
          priority: number;
          schedule_source: string | null;
          scheduled_date: string | null;
          scheduled_time: string | null;
          status: string;
          title: string;
          trash_context: Json | null;
          updated_at: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived_at?: string | null;
          chain_name?: string | null;
          chain_time?: string | null;
          checklist?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string | null;
          deleted_at?: string | null;
          description?: string | null;
          due_date?: string | null;
          due_time?: string | null;
          estimated_hours?: number | null;
          id?: string;
          is_important?: boolean;
          is_urgent?: boolean;
          last_reminded_at?: string | null;
          list_id?: string | null;
          next_task_id?: string | null;
          position?: number;
          priority?: number;
          schedule_source?: string | null;
          scheduled_date?: string | null;
          scheduled_time?: string | null;
          status?: string;
          title: string;
          trash_context?: Json | null;
          updated_at?: string | null;
          user_id: string;
        };
        Update: {
          archived_at?: string | null;
          chain_name?: string | null;
          chain_time?: string | null;
          checklist?: NonNullable<Json>;
          completed_at?: string | null;
          created_at?: string | null;
          deleted_at?: string | null;
          description?: string | null;
          due_date?: string | null;
          due_time?: string | null;
          estimated_hours?: number | null;
          id?: string;
          is_important?: boolean;
          is_urgent?: boolean;
          last_reminded_at?: string | null;
          list_id?: string | null;
          next_task_id?: string | null;
          position?: number;
          priority?: number;
          schedule_source?: string | null;
          scheduled_date?: string | null;
          scheduled_time?: string | null;
          status?: string;
          title?: string;
          trash_context?: Json | null;
          updated_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_list_id_fkey";
            columns: ["user_id", "list_id"];
            isOneToOne: false;
            referencedRelation: "task_lists";
            referencedColumns: ["user_id", "id"];
          },
          {
            foreignKeyName: "tasks_next_task_id_fkey";
            columns: ["user_id", "next_task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
      time_blocks: {
        Row: {
          ends_at: string;
          id: string;
          kind: string;
          starts_at: string;
          task_id: string | null;
          user_id: string;
          version: number;
          zone: string;
        };
        ComputedFields: never;
        Insert: {
          ends_at: string;
          id?: string;
          kind: string;
          starts_at: string;
          task_id?: string | null;
          user_id: string;
          version?: number;
          zone: string;
        };
        Update: {
          ends_at?: string;
          id?: string;
          kind?: string;
          starts_at?: string;
          task_id?: string | null;
          user_id?: string;
          version?: number;
          zone?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_blocks_user_id_task_id_fkey";
            columns: ["user_id", "task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["user_id", "id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      activity_days: { Args: Record<PropertyKey, never>; Returns: Json };
      advance_focus: {
        Args: { completed: string; finished: string; session_id: string; session_version: number };
        Returns: string;
      };
      change_block: { Args: { payload: Json }; Returns: string };
      claim_notifications: { Args: { batch?: number }; Returns: Json };
      delete_my_account: { Args: Record<PropertyKey, never>; Returns: undefined };
      finish_notification: { Args: { job: string; outcome: string; ticket: string }; Returns: boolean };
      focus_control: { Args: { command: string; payload: Json }; Returns: Json };
      focus_transition: {
        Args: { expected?: string; op: string; task?: string; version?: number };
        Returns: Json;
      };
      matrix_pages: { Args: { filters: Json }; Returns: Json };
      move_relative: {
        Args: {
          anchor_id: string;
          anchor_version: string;
          place_after: boolean;
          sort_mode: string;
          source_id: string;
          source_version: string;
        };
        Returns: number;
      };
      order_keys: { Args: { ids: string[] }; Returns: Json };
      planning_window: { Args: { first_day: string; last_day: string }; Returns: Json };
      prepare_export: { Args: Record<PropertyKey, never>; Returns: Json };
      purge_expired_tasks: { Args: Record<PropertyKey, never>; Returns: number };
      queue_notifications: { Args: Record<PropertyKey, never>; Returns: undefined };
      read_reminders: { Args: { task: string }; Returns: Json };
      recovery_page: { Args: { after_id?: string }; Returns: Json };
      restore_backup: { Args: { payload: Json }; Returns: Json };
      set_capacity: {
        Args: { hours_minutes: number[]; override_minutes: number; special: string; week_day: number };
        Returns: undefined;
      };
      task_change: { Args: { args: Json; op: string }; Returns: Json };
      task_choices: {
        Args: { after_id?: string; include_done: boolean; term: string };
        Returns: {
          color: string;
          icon: string;
          id: string;
          label: string;
          sublabel: string;
        }[];
      };
      task_focus_totals: { Args: { ids: string[] }; Returns: Json };
      task_page: { Args: { cursor_key?: Json; filters: Json; page_size?: number }; Returns: Json };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]) | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
